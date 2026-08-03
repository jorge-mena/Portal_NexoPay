import { Injectable, OnModuleDestroy, Logger } from '@nestjs/common';
import Redis from 'ioredis';

/**
 * Servicio de caché Redis con TTL corto (10 segundos) exclusivo para la validación
 * continua de Token Versioning en DashboardAuthGuard sin penalización sobre PostgreSQL.
 *
 * PROPIEDADES ANTI-CARRERA Y REVOCACIÓN INSTANTÁNEA:
 * - Cuando se lee tokenVersion en el guard, se almacena en Redis por un TTL breve de 10s.
 * - Al revocar sesiones o incrementar la versión (logout, cambio de password, reuso de tokens),
 *   se ejecuta invalidateTokenVersion (DEL del key en Redis) de manera síncrona, rompiendo el caché
 *   obsoleto en el acto para que el siguiente request revalide instantáneamente en PostgreSQL.
 */
@Injectable()
export class RedisAuthCache implements OnModuleDestroy {
  private readonly redis: Redis;
  private readonly logger = new Logger(RedisAuthCache.name);
  private readonly TTL_SECONDS = 3; // 3 segundos: absorbe ráfagas concurrentes en UI acotando el peor caso ante fallo catastrófico

  constructor() {
    const host = process.env.REDIS_HOST || 'localhost';
    const port = parseInt(process.env.REDIS_PORT || '6379', 10);

    this.redis = new Redis({
      host,
      port,
      enableOfflineQueue: false,
      lazyConnect: true,
    });

    this.redis.on('error', (err) => {
      this.logger.debug(`[REDIS_AUTH] Error en conexión Redis: ${err.message}. Fallback a Postgres en curso.`);
    });
  }

  async getTokenVersion(userId: string): Promise<number | null> {
    try {
      const val = await this.redis.get(`auth:token_version:${userId}`);
      if (val !== null && val !== undefined) {
        return parseInt(val, 10);
      }
    } catch {
      // Si Redis falla, retornamos null de forma fail-safe para re-consultar en PostgreSQL
    }
    return null;
  }

  async setTokenVersion(userId: string, version: number): Promise<void> {
    try {
      await this.redis.setex(`auth:token_version:${userId}`, this.TTL_SECONDS, version.toString());
    } catch {
      // Ignore
    }
  }

  /**
   * Invalidación activa de caché con resiliencia y reintentos automáticos:
   * Realiza hasta 3 intentos de borrado (DEL) con backoff corto (50ms, 100ms, 200ms) ante fallos transitorios.
   * Si tras los reintentos el borrado falla, emite un log de ERROR CRÍTICO operacional para monitoreo (APM/Datadog),
   * con el respaldo de que el TTL reducido de 3 segundos acota de manera determinista el peor caso imaginable.
   */
  async invalidateTokenVersion(userId: string): Promise<void> {
    const redisKey = `auth:token_version:${userId}`;
    const maxRetries = 3;
    let delayMs = 50;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        await this.redis.del(redisKey);
        return; // Borrado exitoso en Redis
      } catch (error: any) {
        this.logger.warn(
          `[REDIS_AUTH_RETRY] Fallo al invalidar caché para user=${userId} en intento ${attempt}/${maxRetries}: ${error?.message}`,
        );
        if (attempt < maxRetries) {
          await new Promise((resolve) => setTimeout(resolve, delayMs));
          delayMs *= 2; // Backoff exponencial corto
        } else {
          // Alerta operacional crítica ante revocación incompleta en caché
          this.logger.error(
            `[ALERT_CRITICAL_REVOKE_FAIL] ⚠️ Imposible purgar caché Redis de tokenVersion tras ${maxRetries} intentos para user=${userId}. Revocación inmediata incompleta en caché; caducará inexorablemente por TTL al máximo de ${this.TTL_SECONDS} segundos.`,
            error?.stack,
          );
        }
      }
    }
  }

  async onModuleDestroy() {
    await this.redis.quit();
  }
}
