import {
  Injectable,
  UnauthorizedException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../database/prisma.service';
import { RedisAuthCache } from './redis-auth.cache';
import { DashboardRole } from '@prisma/client';
import * as bcrypt from 'bcrypt';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  // Hash bcrypt cost 12 constante para protección contra timing attacks de enumeración de usuarios
  private readonly dummyBcryptHash = '$2b$12$eOa/R3u3Qv.8gE5Qf1wO5eYxU2w4vR3u3Qv.8gE5Qf1wO5eYxU2w4';

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly redisAuthCache: RedisAuthCache,
  ) {}

  /**
   * Autentica un DashboardUser usando comparación hash resistente a timing attacks
   * y adjuntando el tokenVersion al claim de los JWT de sesión.
   */
  async login(email: string, pass: string) {
    // 1. Buscar al usuario en la base de datos por su email público
    const user = await this.prisma.dashboardUser.findUnique({
      where: { email: email.toLowerCase() },
    });

    // 2. Si el usuario no existe, evaluar bcrypt.compare contra un dummy hash de costo 12
    const targetHash = user ? user.passwordHash : this.dummyBcryptHash;
    const isMatch = await bcrypt.compare(pass, targetHash);

    if (!user || !isMatch) {
      this.logger.warn(`[AUTH_LOGIN] Intento fallido de login para email=${email}`);
      throw new UnauthorizedException('Credenciales inválidas');
    }

    if (!user.isActive) {
      this.logger.warn(`[AUTH_LOGIN] Usuario inactivo intentó acceder: ${email}`);
      throw new ForbiddenException('Su cuenta está desactivada');
    }

    // 3. Emitir el par de tokens JWT incluyendo el tokenVersion actual y el email en el claim
    const { accessToken, refreshToken } = await this.generateTokenPair(
      user.id,
      user.email,
      user.role,
      user.merchantId,
      user.tokenVersion,
    );

    await this.updateRefreshTokenHash(user.id, refreshToken);

    return {
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        merchantId: user.merchantId,
      },
      accessToken,
      refreshToken,
    };
  }

  /**
   * Intercambia un refresh token por un nuevo par de tokens (Rotación de Refresh Tokens).
   * Ante reuso o posible robo, incrementa tokenVersion e invalida en el acto el caché en Redis.
   */
  async refresh(oldRefreshToken: string) {
    let payload: any;
    try {
      payload = await this.jwtService.verifyAsync(oldRefreshToken, {
        secret: process.env.JWT_REFRESH_SECRET || 'fallback_refresh_secret_key',
      });
    } catch {
      throw new UnauthorizedException('Refresh Token expirado o inválido');
    }

    const userId = payload.sub;
    const user = await this.prisma.dashboardUser.findUnique({
      where: { id: userId },
    });

    if (!user || !user.isActive || !user.currentRefreshTokenHash) {
      throw new UnauthorizedException('Sesión revocada o inválida');
    }

    // Comparación segura del refresh token rotado
    const isRefreshValid = await bcrypt.compare(
      oldRefreshToken,
      user.currentRefreshTokenHash,
    );

    if (!isRefreshValid) {
      // Posible robo o reutilización: Revocación instantánea en BD + Invalidación en Redis de accessToken
      await this.prisma.dashboardUser.update({
        where: { id: user.id },
        data: {
          currentRefreshTokenHash: null,
          tokenVersion: { increment: 1 },
        },
      });
      await this.redisAuthCache.invalidateTokenVersion(user.id);

      this.logger.error(
        `[AUTH_REFRESH_REUSE] Intento de reutilización de Refresh Token revocado para user=${userId}. Revocación instantánea de JWTs ejecutada.`,
      );
      throw new UnauthorizedException('Reutilización de token detectada. Inicie sesión nuevamente.');
    }

    // ROTACIÓN DE TOKENS: Emitir un nuevo par y reemplazar el hash en DB
    const { accessToken, refreshToken } = await this.generateTokenPair(
      user.id,
      user.email,
      user.role,
      user.merchantId,
      user.tokenVersion,
    );
    await this.updateRefreshTokenHash(user.id, refreshToken);

    return {
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        merchantId: user.merchantId,
      },
      accessToken,
      refreshToken,
    };
  }

  /**
   * Cierre de sesión (Logout): Incrementa tokenVersion y borra la caché en Redis
   * para invalidar en el acto cualquier accessToken en circulación.
   */
  async logout(userId: string): Promise<void> {
    await this.prisma.dashboardUser.update({
      where: { id: userId },
      data: {
        currentRefreshTokenHash: null,
        tokenVersion: { increment: 1 },
      },
    });
    await this.redisAuthCache.invalidateTokenVersion(userId);
    this.logger.log(`[AUTH_LOGOUT] Sesión e historial de accessToken revocados al instante para user=${userId}`);
  }

  /**
   * Cambio de contraseña: Verifies current password, actualiza el hash e invalida
   * instantáneamente todas las sesiones en circulación, emitiendo solo un nuevo token pair para la sesión actual.
   */
  async changePassword(userId: string, currentPass: string, newPass: string) {
    const user = await this.prisma.dashboardUser.findUnique({
      where: { id: userId },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('Usuario inexistente o desactivado');
    }

    const isMatch = await bcrypt.compare(currentPass, user.passwordHash);
    if (!isMatch) {
      throw new UnauthorizedException('La contraseña actual es incorrecta');
    }

    const passwordHash = await bcrypt.hash(newPass, 12);

    // Revocación instantánea de todas las sesiones pasadas
    const updatedUser = await this.prisma.dashboardUser.update({
      where: { id: userId },
      data: {
        passwordHash,
        tokenVersion: { increment: 1 },
      },
    });
    await this.redisAuthCache.invalidateTokenVersion(userId);

    // Emitimos nuevo par con el tokenVersion incrementado para preservar exclusivamente esta sesión
    const { accessToken, refreshToken } = await this.generateTokenPair(
      updatedUser.id,
      updatedUser.email,
      updatedUser.role,
      updatedUser.merchantId,
      updatedUser.tokenVersion,
    );
    await this.updateRefreshTokenHash(updatedUser.id, refreshToken);

    this.logger.log(`[AUTH_CHANGE_PASSWORD] Contraseña cambiada y sesiones pasadas revocadas para user=${userId}`);

    return {
      user: {
        id: updatedUser.id,
        email: updatedUser.email,
        role: updatedUser.role,
        merchantId: updatedUser.merchantId,
      },
      accessToken,
      refreshToken,
    };
  }

  /**
   * Revocación administrativa de todas las sesiones del usuario.
   *
   * ⚠️ REQUISITO ARQUITECTÓNICO OBLIGATORIO PARA DESACTIVACIÓN (isActive = false):
   * Cualquier endpoint futuro de desactivación o suspensión de cuenta (ej. al poner isActive: false)
   * DEBE estrictamente invocar este método o incluir tokenVersion: { increment: 1 } y la purgación en Redis
   * dentro de su misma transacción, asegurando que un cache hit no salte la revalidación de isActive.
   */
  async revokeAllUserSessions(userId: string): Promise<void> {
    await this.prisma.dashboardUser.update({
      where: { id: userId },
      data: {
        currentRefreshTokenHash: null,
        tokenVersion: { increment: 1 },
      },
    });
    await this.redisAuthCache.invalidateTokenVersion(userId);
    this.logger.warn(`[AUTH_REVOKE_ALL] Todas las sesiones y tokens revocados para user=${userId}`);
  }

  private async generateTokenPair(
    userId: string,
    email: string,
    role: DashboardRole,
    merchantId: string | null,
    tokenVersion: number,
  ) {
    const accessPayload = { sub: userId, email, role, merchantId, tokenVersion, type: 'access' };
    const refreshPayload = { sub: userId, tokenVersion, type: 'refresh' };

    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(accessPayload, {
        secret: process.env.JWT_SECRET || 'fallback_access_secret_key',
        expiresIn: '15m', // 15 minutos (corta duración, con invalidación instantánea por tokenVersion)
      }),
      this.jwtService.signAsync(refreshPayload, {
        secret: process.env.JWT_REFRESH_SECRET || 'fallback_refresh_secret_key',
        expiresIn: '7d', // 7 días con rotación
      }),
    ]);

    return { accessToken, refreshToken };
  }

  private async updateRefreshTokenHash(userId: string, refreshToken: string) {
    const hash = await bcrypt.hash(refreshToken, 10);
    await this.prisma.dashboardUser.update({
      where: { id: userId },
      data: { currentRefreshTokenHash: hash },
    });
  }
}

