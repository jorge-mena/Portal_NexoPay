import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { PrismaService } from '../database/prisma.service';
import { SsrfValidatorUtil } from './ssrf-validator.util';
import { HmacSignerUtil } from './hmac-signer.util';
import { WebhookDeliveryLog, WebhookDeliveryStatus, WebhookEndpoint, Prisma } from '@prisma/client';
import { firstValueFrom } from 'rxjs';

@Injectable()
export class WebhookService {
  private readonly logger = new Logger(WebhookService.name);
  private readonly MAX_DELIVERY_ATTEMPTS = 8;
  private readonly REQUEST_TIMEOUT_MS = 10000; // 10 segundos

  constructor(
    private readonly prisma: PrismaService,
    private readonly httpService: HttpService,
  ) {}

  /**
   * Registra un nuevo endpoint de webhook para una cuenta dada.
   */
  async registerEndpoint(accountId: string, url: string, secret: string): Promise<WebhookEndpoint> {
    await SsrfValidatorUtil.validateUrl(url);

    return this.prisma.webhookEndpoint.create({
      data: {
        accountId,
        url,
        secret,
        isActive: true,
      },
    });
  }

  /**
   * Registra un nuevo endpoint de webhook vinculado a un merchant (modelo Stripe-like).
   * El merchantId proviene del contexto autenticado, no del body.
   */
  async registerEndpointForMerchant(merchantId: string, url: string, secret: string): Promise<WebhookEndpoint> {
    await SsrfValidatorUtil.validateUrl(url);

    return this.prisma.webhookEndpoint.create({
      data: {
        merchantId,
        url,
        secret,
        isActive: true,
      },
    });
  }

  /**
   * Encola la notificación de un evento camt.054 a los endpoints registrados de la cuenta.
   * Soporta ejecución dentro de una transacción interactiva de PostgreSQL (tx).
   */
  async enqueueNotification(
    accountId: string,
    eventId: string,
    eventType: string,
    payload: any,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    const db = tx || this.prisma;
    const endpoints = await db.webhookEndpoint.findMany({
      where: { accountId, isActive: true },
    });

    if (endpoints.length === 0) {
      this.logger.log(`No hay endpoints de webhook configurados para la cuenta ${accountId}. Notificación ignorada.`);
      return;
    }

    for (const endpoint of endpoints) {
      await db.webhookDeliveryLog.create({
        data: {
          endpointId: endpoint.id,
          eventId,
          eventType,
          payload,
          status: WebhookDeliveryStatus.PENDING,
          attemptCount: 0,
          nextRetryAt: new Date(),
        },
      });
      this.logger.log(`Webhook encolado para el endpoint ${endpoint.id} (Evento: ${eventId})`);
    }
  }

  /**
   * Encola la notificación de un evento a los endpoints registrados de un merchant.
   * Soporta ejecución dentro de una transacción interactiva de PostgreSQL (tx).
   */
  async enqueueNotificationForMerchant(
    merchantId: string,
    eventId: string,
    eventType: string,
    payload: any,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    const db = tx || this.prisma;
    const endpoints = await db.webhookEndpoint.findMany({
      where: { merchantId, isActive: true },
    });

    if (endpoints.length === 0) {
      this.logger.log(`No hay endpoints de webhook configurados para el merchant ${merchantId}. Notificación ignorada.`);
      return;
    }

    for (const endpoint of endpoints) {
      await db.webhookDeliveryLog.create({
        data: {
          endpointId: endpoint.id,
          eventId,
          eventType,
          payload,
          status: WebhookDeliveryStatus.PENDING,
          attemptCount: 0,
          nextRetryAt: new Date(),
        },
      });
      this.logger.log(`Webhook encolado para merchant ${merchantId} en endpoint ${endpoint.id} (Evento: ${eventType})`);
    }
  }

  /**
   * Intenta el despacho HTTP de una entrega de Webhook individual.
   */
  async dispatchSingleDelivery(log: WebhookDeliveryLog & { endpoint: WebhookEndpoint }): Promise<void> {
    const startTime = Date.now();
    const attempt = log.attemptCount + 1;

    try {
      // 1. Validar URL (Protección SSRF y DNS Rebinding)
      await SsrfValidatorUtil.validateUrl(log.endpoint.url);

      // 2. Firmar el payload con el secreto del cliente + Timestamp anti-replay
      const signed = HmacSignerUtil.sign(log.payload, log.endpoint.secret);

      // 3. Petición HTTP POST con timeout estricto de 10s
      const response = await firstValueFrom(
        this.httpService.post(log.endpoint.url, signed.payloadString, {
          headers: signed.headers,
          timeout: this.REQUEST_TIMEOUT_MS,
          validateStatus: () => true, // Capturamos todos los códigos HTTP para evaluar 2xx manualmente
        }),
      );

      const requestDurationMs = Date.now() - startTime;
      const isSuccess = response.status >= 200 && response.status < 300;

      if (isSuccess) {
        // Entrega Exitosa (Cualquier código 2xx)
        await this.prisma.webhookDeliveryLog.update({
          where: { id: log.id },
          data: {
            status: WebhookDeliveryStatus.DELIVERED,
            attemptCount: attempt,
            lastResponseCode: response.status,
            requestDurationMs,
            updatedAt: new Date(),
          },
        });

        this.logger.log(
          `[WEBHOOK_DELIVERED] Webhook ${log.id} entregado exitosamente a ${log.endpoint.url} (HTTP ${response.status}) en ${requestDurationMs}ms`,
        );
      } else {
        // Respuesta no-2xx del servidor destino
        await this.handleFailure(
          log,
          attempt,
          response.status,
          `HTTP status ${response.status}: ${JSON.stringify(response.data).substring(0, 200)}`,
          requestDurationMs,
        );
      }
    } catch (error: any) {
      const requestDurationMs = Date.now() - startTime;
      const errorMessage = error?.message || 'Error desconocido de red/timeout';

      await this.handleFailure(log, attempt, null, errorMessage, requestDurationMs);
    }
  }

  /**
   * Maneja el cálculo de Exponential Backoff + Jitter y la transición a FAILED_PERMANENTLY tras N intentos.
   */
  private async handleFailure(
    log: WebhookDeliveryLog,
    attempt: number,
    responseCode: number | null,
    errorMessage: string,
    durationMs: number,
  ): Promise<void> {
    if (attempt >= this.MAX_DELIVERY_ATTEMPTS) {
      // Excedió el límite máximo de 8 reintentos -> FAILED_PERMANENTLY
      await this.prisma.webhookDeliveryLog.update({
        where: { id: log.id },
        data: {
          status: WebhookDeliveryStatus.FAILED_PERMANENTLY,
          attemptCount: attempt,
          lastResponseCode: responseCode,
          requestDurationMs: durationMs,
          lastError: `Exceeded max attempts (${this.MAX_DELIVERY_ATTEMPTS}). Last error: ${errorMessage}`,
          updatedAt: new Date(),
        },
      });

      this.logger.error(
        `[WEBHOOK_FAILED_PERMANENTLY] Webhook ${log.id} marcado como FAILED_PERMANENTLY tras ${attempt} intentos.`,
      );
    } else {
      // Cálculo de Backoff Exponencial + Jitter
      // Base: 5 segundos. 5s * 2^(attempt-1) + Jitter aleatorio (0 - 3s)
      const baseDelayMs = 5000 * Math.pow(2, attempt - 1);
      const jitterMs = Math.floor(Math.random() * 3000);
      const totalDelayMs = baseDelayMs + jitterMs;

      const nextRetryAt = new Date(Date.now() + totalDelayMs);

      await this.prisma.webhookDeliveryLog.update({
        where: { id: log.id },
        data: {
          status: WebhookDeliveryStatus.PENDING,
          attemptCount: attempt,
          nextRetryAt,
          lastResponseCode: responseCode,
          requestDurationMs: durationMs,
          lastError: errorMessage,
          updatedAt: new Date(),
        },
      });

      this.logger.warn(
        `[WEBHOOK_RETRY_SCHEDULED] Webhook ${log.id} falló (Intento ${attempt}/${this.MAX_DELIVERY_ATTEMPTS}). Próximo reintento en ${Math.round(totalDelayMs / 1000)}s (${nextRetryAt.toISOString()}). Error: ${errorMessage}`,
      );
    }
  }
}
