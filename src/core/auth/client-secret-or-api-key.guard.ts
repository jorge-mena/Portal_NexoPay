import {
  Injectable,
  CanActivate,
  ExecutionContext,
  NotFoundException,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { ApiKeyAuthGuard } from './api-key-auth.guard';
import { timingSafeEqual } from 'crypto';

/**
 * Guard híbrido para endpoints que admiten tanto administración privada de servidor/dashboard
 * (vía ApiKeyAuthGuard: sk_... o JWT de sesión de comerciante) como acceso público desde el Checkout
 * del navegador del cliente final utilizando su `client_secret` de un solo uso.
 *
 * POLÍTICA DE SEGURIDAD PARA CHECKOUT PÚBLICO:
 * 1. El `client_secret` actúa como la credencial primaria de autorización.
 * 2. La comparación contra el valor almacenado en PostgreSQL se ejecuta invariablemente en TIEMPO CONSTANTE
 *    (`timingSafeEqual`) para prevenir ataques por canal lateral (timing attacks).
 * 3. Si no se adjunta un client_secret válido o no coincide, el sistema NUNCA responde 401 ni 403;
 *    en su lugar responde 404 (Not Found) para no revelar a terceros sin credenciales si un determinado UUID existe en el sistema.
 */
@Injectable()
export class ClientSecretOrApiKeyGuard implements CanActivate {
  private readonly logger = new Logger(ClientSecretOrApiKeyGuard.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly apiKeyAuthGuard: ApiKeyAuthGuard,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const authHeader = request.headers['authorization'] || '';
    const pubKeyHeader = request.headers['x-publishable-key'];
    const clientSecret =
      request.query?.client_secret ||
      request.body?.client_secret ||
      request.body?.clientSecret ||
      request.headers['x-client-secret'];

    // Si no es un intento con client_secret y la solicitud porta credenciales de administrador (sk_ o sesión JWT)
    const isSecretKeyOrJwt =
      authHeader.startsWith('Bearer sk_') ||
      authHeader.startsWith('sk_') ||
      (!clientSecret && !pubKeyHeader && !authHeader.startsWith('Bearer pk_') && !authHeader.startsWith('pk_'));

    if (isSecretKeyOrJwt && !clientSecret) {
      // Delegar directamente al ApiKeyAuthGuard para validar clave secreta o sesión humana de dashboard
      return this.apiKeyAuthGuard.canActivate(context);
    }

    // --- CAMINO: Autenticación por Client Secret (Navegador del Cliente Final) ---
    if (!clientSecret || typeof clientSecret !== 'string') {
      throw new NotFoundException('PaymentIntent no encontrado');
    }

    const intentId = request.params?.id;
    if (!intentId || typeof intentId !== 'string') {
      throw new NotFoundException('PaymentIntent no encontrado');
    }

    // Buscar el intent y el merchant asociado
    const intent = await this.prisma.paymentIntent.findUnique({
      where: { id: intentId },
      include: {
        merchant: {
          select: {
            id: true,
            name: true,
            email: true,
            publishableKey: true,
            isActive: true,
          },
        },
      },
    });

    if (!intent || !intent.merchant || !intent.merchant.isActive || !intent.clientSecret) {
      throw new NotFoundException('PaymentIntent no encontrado');
    }

    // Validación criptográfica en TIEMPO CONSTANTE del client_secret
    const storedBuf = Buffer.from(intent.clientSecret, 'utf8');
    const inputBuf = Buffer.from(clientSecret.trim(), 'utf8');

    if (storedBuf.length !== inputBuf.length || !timingSafeEqual(storedBuf, inputBuf)) {
      this.logger.warn(`[CLIENT_SECRET_MISMATCH] Intento fallido de consulta/confirmación sobre Intent ${intentId}`);
      throw new NotFoundException('PaymentIntent no encontrado');
    }

    // Opcional: Si se envía una publishableKey de contexto, validar que pertenezca al comerciante del cobro
    let providedPubKey: string | undefined;
    if (pubKeyHeader && typeof pubKeyHeader === 'string') {
      providedPubKey = pubKeyHeader.trim();
    } else if (typeof authHeader === 'string') {
      const parts = authHeader.split(' ');
      if (parts.length === 2 && (parts[0] === 'Bearer' || parts[0] === 'pk')) {
        const key = parts[1].trim();
        if (key.startsWith('pk_')) providedPubKey = key;
      } else if (authHeader.startsWith('pk_')) {
        providedPubKey = authHeader.trim();
      }
    }

    if (providedPubKey && providedPubKey !== intent.merchant.publishableKey) {
      this.logger.warn(`[PUBLISHABLE_KEY_MISMATCH] Publishable key ajena al merchant propietario del intent ${intentId}`);
      throw new NotFoundException('PaymentIntent no encontrado');
    }

    // Adjuntar en request.merchant el contexto verificado para que los servicios consuman la solicitud con seguridad
    request.merchant = {
      id: intent.merchant.id,
      name: intent.merchant.name,
      email: intent.merchant.email,
      publishableKey: intent.merchant.publishableKey,
    };
    request.isPublicCheckout = true;

    return true;
  }
}
