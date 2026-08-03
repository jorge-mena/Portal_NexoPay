import { Injectable, ExecutionContext } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

@Injectable()
export class CompositeThrottlerGuard extends ThrottlerGuard {
  /**
   * Genera la clave de rastreo (Tracker Key) para el Rate Limiter.
   * Aplica un límite compuesto evaluando tanto la IP real del cliente (resolviendo X-Forwarded-For)
   * como la Identidad del Comercio (Header x-merchant-id o x-api-key).
   */
  protected async getTracker(req: Record<string, any>): Promise<string> {
    const clientIp = req.ips?.length ? req.ips[0] : req.ip || req.connection?.remoteAddress || 'unknown-ip';
    const merchantId = req.headers['x-merchant-id'] || req.headers['x-api-key'] || 'anonymous-merchant';

    // Clave compuesta: MerchantID + IP
    return `merchant:${merchantId}:ip:${clientIp}`;
  }
}
