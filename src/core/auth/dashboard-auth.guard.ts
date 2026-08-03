import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '../database/prisma.service';
import { RedisAuthCache } from './redis-auth.cache';
import { DashboardRole } from '@prisma/client';
import { ROLES_KEY } from './roles.decorator';

/**
 * Guard de sesión humana basado en JWT y Token Versioning para el Dashboard.
 *
 * VALIDACIÓN Y REVOCATION INSTANTÁNEA:
 * 1. Extrae el JWT de la cookie httpOnly "accessToken" (o cabecera Authorization: Bearer <jwt>).
 * 2. Verifica la firma y vigencia del JWT con JwtService.
 * 3. Valida contra Redis (TTL 10s) que la versión tokenVersion del JWT coincida con la del usuario,
 *    rechazando al instante (401) cualquier accessToken que haya sido emitido previo a un logout,
 *    cambio de contraseña o detección de anomalías.
 */
@Injectable()
export class DashboardAuthGuard implements CanActivate {
  private readonly logger = new Logger(DashboardAuthGuard.name);

  constructor(
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
    private readonly redisAuthCache: RedisAuthCache,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();

    // 1. Extraer JWT desde cookie httpOnly o cabecera Bearer
    let token = request.cookies?.accessToken;
    if (!token) {
      const authHeader = request.headers['authorization'];
      if (authHeader && authHeader.startsWith('Bearer ')) {
        const potentialJwt = authHeader.substring(7).trim();
        // Diferenciar JWT de secret keys (sk_...)
        if (!potentialJwt.startsWith('sk_') && !potentialJwt.startsWith('pk_')) {
          token = potentialJwt;
        }
      }
    }

    if (!token) {
      throw new UnauthorizedException('Sesión de dashboard no auténticada o token expirado');
    }

    // 2. Verificar firma de JWT
    let payload: any;
    try {
      payload = await this.jwtService.verifyAsync(token, {
        secret: process.env.JWT_SECRET || 'fallback_access_secret_key',
      });
    } catch {
      throw new UnauthorizedException('Token JWT de dashboard inválido o expirado');
    }

    if (payload.type !== 'access') {
      throw new UnauthorizedException('Tipo de token inválido para esta operación');
    }

    // 3. Validación de Token Versioning usando Redis con TTL corto (y fallback a PostgreSQL)
    let currentTokenVersion = await this.redisAuthCache.getTokenVersion(payload.sub);
    let user: any = null;

    if (currentTokenVersion === null) {
      // Cache miss: consultar en PostgreSQL
      user = await this.prisma.dashboardUser.findUnique({
        where: { id: payload.sub },
      });

      if (!user || !user.isActive) {
        throw new UnauthorizedException('Cuenta de dashboard inexistente o desactivada');
      }

      const versionNumber: number = user.tokenVersion ?? 0;
      currentTokenVersion = versionNumber;
      // Almacenar en caché de Redis por 10 segundos para descodificar carga en DB
      await this.redisAuthCache.setTokenVersion(payload.sub, versionNumber);
    }

    // Validación de revocación instantánea: rechazar si el token fue firmado con una versión anterior
    if (payload.tokenVersion === undefined || payload.tokenVersion !== currentTokenVersion) {
      this.logger.warn(
        `[REVOKE_INSTANTONE] Token rechazado por versión obsoleta: JWT version (${payload.tokenVersion}) vs versión actual (${currentTokenVersion}) para user=${payload.sub}`,
      );
      throw new UnauthorizedException('Su sesión fue revocada por motivos de seguridad o cierre de sesión.');
    }

    // 4. Inyectar contexto human-user en request (cero queries a BD cuando hay cache hit)
    if (user) {
      request.user = {
        id: user.id,
        email: user.email,
        role: user.role,
        merchantId: user.merchantId,
      };
    } else {
      request.user = {
        id: payload.sub,
        email: payload.email,
        role: payload.role,
        merchantId: payload.merchantId,
      };
    }

    // 5. Verificación de control de acceso por roles (@Roles)
    const requiredRoles = this.reflector.getAllAndOverride<DashboardRole[]>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (requiredRoles && requiredRoles.length > 0) {
      if (!requiredRoles.includes(request.user.role)) {
        this.logger.warn(
          `[DASHBOARD_AUTH] Acceso denegado a user=${request.user.email} (Rol: ${request.user.role}). Requería: ${requiredRoles.join(', ')}`,
        );
        throw new ForbiddenException('Permisos insuficientes para realizar esta acción de administración.');
      }
    }

    return true;
  }
}
