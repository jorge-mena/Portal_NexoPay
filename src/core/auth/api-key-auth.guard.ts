import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../database/prisma.service';
import { DashboardRole } from '@prisma/client';
import { createHash, timingSafeEqual } from 'crypto';

/**
 * Guard de autenticación dual para endpoints de Merchant (PaymentIntents, Refunds, Payouts, Balance, etc.).
 *
 * SOPORTE DUAL DE CREDENCIALES:
 * 1. Autenticación de Dashboard (Humanos): Acepta un JWT válido en la cookie httpOnly "accessToken"
 *    (o cabecera Bearer <jwt>) de un usuario logueado con rol MERCHANT_ADMIN y merchantId coincidente.
 * 2. Autenticación de Integración (Servidor a Servidor): Acepta la Secret Key del comercio (sk_live_...)
 *    en el header Authorization y la valida en tiempo constante contra su hash SHA-256 almacenado.
 *
 * En ambos casos, inyecta request.merchant con la metadata pública para consumo uniforme de los controladores.
 */
@Injectable()
export class ApiKeyAuthGuard implements CanActivate {
  private readonly logger = new Logger(ApiKeyAuthGuard.name);
  private readonly dummyHashBuffer = createHash('sha256').update('dummy_secret_key_constant_time_buffer').digest();

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const authHeader = request.headers['authorization'];
    const cookieToken = request.cookies?.accessToken;

    let secretKeyToken: string | null = null;
    let jwtToken: string | null = null;

    // Diferenciar entre Secret Key (sk_...) y JWT de Sesión
    if (authHeader) {
      const token = authHeader.startsWith('Bearer ')
        ? authHeader.substring(7).trim()
        : authHeader.trim();

      if (token.startsWith('sk_')) {
        secretKeyToken = token;
      } else if (!token.startsWith('pk_')) {
        jwtToken = token;
      }
    }

    if (!jwtToken && cookieToken) {
      jwtToken = cookieToken;
    }

    if (!secretKeyToken && !jwtToken) {
      throw new UnauthorizedException('Se requiere API Key (sk_...) o sesión JWT válida de dashboard');
    }

    // --- CAMINO 1: Autenticación por Sesión Humana (JWT de Dashboard) ---
    if (jwtToken) {
      try {
        const payload = await this.jwtService.verifyAsync(jwtToken, {
          secret: process.env.JWT_SECRET || 'fallback_access_secret_key',
        });

        if (payload.type === 'access' && payload.sub && payload.merchantId) {
          const user = await this.prisma.dashboardUser.findUnique({
            where: { id: payload.sub },
          });

          if (user && user.isActive && user.role === DashboardRole.MERCHANT_ADMIN && user.merchantId) {
            const merchant = await this.prisma.merchant.findUnique({
              where: { id: user.merchantId },
            });

            if (merchant && merchant.isActive) {
              request.merchant = {
                id: merchant.id,
                name: merchant.name,
                email: merchant.email,
                publishableKey: merchant.publishableKey,
              };
              request.user = {
                id: user.id,
                email: user.email,
                role: user.role,
                merchantId: user.merchantId,
              };
              this.logger.debug(`[AUTH_JWT] Acceso concedido por sesión de dashboard al merchant ${merchant.id}`);
              return true;
            }
          }
        }
      } catch (e) {
        // Si falló la verificación JWT y no hay secret key alternativa, lanzar error
        if (!secretKeyToken) {
          throw new UnauthorizedException('Sesión JWT de dashboard expirada o inválida');
        }
      }
    }

    // --- CAMINO 2: Autenticación Servidor-a-Servidor por Secret Key (sk_...) ---
    if (!secretKeyToken) {
      throw new UnauthorizedException('Credenciales de autenticación no válidas');
    }

    const merchantId = this.extractMerchantIdFromToken(secretKeyToken);

    // 1. Localizar el merchant por su ID público (NO por el hash del secreto)
    const merchant = merchantId
      ? await this.prisma.merchant.findUnique({ where: { id: merchantId } })
      : null;

    // 2. Preparar Buffers de 32 bytes para la comparación en tiempo constante
    const providedBuffer = createHash('sha256').update(secretKeyToken).digest();
    const storedBuffer = merchant
      ? Buffer.from(merchant.secretKeyHash, 'hex')
      : this.dummyHashBuffer;

    // 3. Comparación atómica en tiempo constante con crypto.timingSafeEqual
    const isSecretValid = timingSafeEqual(providedBuffer, storedBuffer);
    const isAuthenticated = isSecretValid && !!merchant;

    if (!isAuthenticated) {
      this.logger.warn(
        `[AUTH] Intento de autenticación fallido para token con id=${merchantId ?? 'desconocido'}`,
      );
      throw new UnauthorizedException('Secret Key inválida');
    }

    if (!merchant.isActive) {
      this.logger.warn(
        `[AUTH] Merchant ${merchant.id} intentó autenticarse pero está inactivo`,
      );
      throw new ForbiddenException('Merchant desactivado');
    }

    // Inyectar el merchant en el request para uso downstream
    request.merchant = {
      id: merchant.id,
      name: merchant.name,
      email: merchant.email,
      publishableKey: merchant.publishableKey,
    };

    return true;
  }

  private extractMerchantIdFromToken(token: string): string | null {
    if (!token.startsWith('sk_')) {
      return null;
    }

    const parts = token.split('_');
    if (parts.length >= 4 && (parts[1] === 'live' || parts[1] === 'test')) {
      return parts[2];
    }
    if (parts.length >= 3) {
      return parts[1];
    }
    return null;
  }
}

