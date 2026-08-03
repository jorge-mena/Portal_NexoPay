import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../database/prisma.service';
import { WebhookService } from './webhook.service';
import { WebhookDeliveryLog, WebhookEndpoint } from '@prisma/client';

type DeliveryLogWithEndpoint = WebhookDeliveryLog & { endpoint: WebhookEndpoint };

@Injectable()
export class WebhookPollerService {
  private readonly logger = new Logger(WebhookPollerService.name);
  private isPolling = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly webhookService: WebhookService,
  ) {}

  /**
   * Poller persistente que recupera webhooks pendientes con retardo vencido.
   * Se ejecuta cada 10 segundos.
   */
  @Cron(CronExpression.EVERY_10_SECONDS)
  async pollPendingWebhooks() {
    if (this.isPolling) return;
    this.isPolling = true;

    try {
      const now = new Date();

      /**
       * CONCURRENCIA & LOCKING EN BASE DE DATOS:
       * Para evitar que múltiples instancias del backend despachen el mismo webhook simultáneamente,
       * ejecutamos una transacción interactiva con `SELECT ... FOR UPDATE` sobre los registros
       * de `webhook_delivery_logs` cuyo `nextRetryAt` ya haya expirado.
       */
      const pendingLogs = await this.prisma.$transaction(async (tx) => {
        const rawLogs = await tx.$queryRaw<WebhookDeliveryLog[]>`
          SELECT id, "endpointId", "eventId", "eventType", payload, status, "attemptCount", "nextRetryAt", "lastResponseCode", "requestDurationMs", "lastError", "createdAt", "updatedAt"
          FROM "WebhookDeliveryLog"
          WHERE status = 'PENDING'
            AND "nextRetryAt" <= ${now}
          ORDER BY "nextRetryAt" ASC
          LIMIT 20
          FOR UPDATE
        `;

        if (!rawLogs || rawLogs.length === 0) return [];

        const logIds = rawLogs.map((l) => l.id);

        return tx.webhookDeliveryLog.findMany({
          where: { id: { in: logIds } },
          include: { endpoint: true },
        });
      });

      for (const log of pendingLogs as DeliveryLogWithEndpoint[]) {
        if (!log.endpoint || !log.endpoint.isActive) {
          this.logger.warn(`Endpoint ${log.endpointId} inactivo o no encontrado. Saltando entrega.`);
          continue;
        }

        await this.webhookService.dispatchSingleDelivery(log);
      }
    } catch (error) {
      this.logger.error('Error durante el polling de webhooks pendientes', error);
    } finally {
      this.isPolling = false;
    }
  }
}
