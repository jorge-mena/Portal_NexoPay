import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../database/prisma.service';
import { KafkaProducerService } from './kafka-producer.service';
import { OutboxStatus, OutboxEvent } from '@prisma/client';

@Injectable()
export class OutboxPublisherService {
  private readonly logger = new Logger(OutboxPublisherService.name);
  private isProcessing = false;
  private readonly MAX_RETRIES = 5;

  constructor(
    private readonly prisma: PrismaService,
    private readonly kafkaProducer: KafkaProducerService,
  ) {}

  /**
   * Polling Publisher para el Transactional Outbox Pattern.
   * Se ejecuta cada 5 segundos.
   * 
   * NOTA SOBRE ESTÁNDAR DE ORO (DEBEZIUM / CDC):
   * En un entorno bancario de producción enterprise, este servicio de polling se reemplaza por
   * Debezium / CDC (Change Data Capture), el cual lee el Write-Ahead Log (WAL) de PostgreSQL
   * de forma nativa e instantánea sin sobrecargar la base de datos con consultas periódicas.
   */
  @Cron(CronExpression.EVERY_5_SECONDS)
  async processOutboxEvents() {
    if (this.isProcessing) return;
    this.isProcessing = true;

    try {
      /**
       * EXPLICACIÓN ARQUITECTÓNICA DE SINGLE-INSTANCE Y FOR UPDATE SIN SKIP LOCKED:
       * 
       * En esta fase, el publisher corre en una sola instancia.
       * Usamos `SELECT ... FOR UPDATE` (sin SKIP LOCKED) para leer los eventos pendientes en estricto
       * orden de creación (`createdAt ASC`).
       * 
       * ¿Por qué NO usamos SKIP LOCKED con múltiples workers en esta fase?
       * Si ejecutáramos múltiples workers en paralelo usando SKIP LOCKED por fila individual:
       * Worker 1 podría tomar el Evento #1 del recurso (ej: Pago creado).
       * Worker 2 podría tomar el Evento #2 del recurso (ej: Captura de pago) porque la fila del Evento #1 está bloqueada.
       * Si Worker 2 publica a Kafka antes que Worker 1, se rompería la garantía de orden secuencial
       * por `partitionKey`, contradiciendo la regla de oro del ordenamiento de partición en Kafka.
       * 
       * ESTRATEGIA DE ESCALADO FUTURO (PARALLEL WORKERS):
       * Para escalar a múltiples workers manteniendo el orden por partitionKey:
       * Se particiona el trabajo asignando un rango de claves a cada worker mediante un hash consistente
       * (ej: `abs(hash(partitionKey)) % N_WORKERS == WORKER_ID`). De este modo, cada worker procesa y bloquea
       * exclusivamente un subconjunto de claves de forma aislada y ordenada.
       */
      const pendingEvents = await this.prisma.$transaction(async (tx) => {
        const events = await tx.$queryRaw<OutboxEvent[]>`
          SELECT id, "aggregateType", "aggregateId", "eventType", "partitionKey", payload, status, "retryCount", "lastError", "createdAt", "updatedAt"
          FROM "OutboxEvent"
          WHERE status = 'PENDING_PUBLISH'
          ORDER BY "createdAt" ASC
          LIMIT 20
          FOR UPDATE
        `;

        return events;
      });

      for (const event of pendingEvents) {
        await this.publishSingleEvent(event);
      }
    } catch (error) {
      this.logger.error('Error durante la ejecución del Outbox Publisher', error);
    } finally {
      this.isProcessing = false;
    }
  }

  private async publishSingleEvent(event: OutboxEvent) {
    try {
      if (event.aggregateType === 'PaymentIntent') {
        // Pasarela de Pagos (Stripe-like): Publica al tópico payment.intent.events.v1 con merchantId como partition key
        await this.kafkaProducer.publishPaymentIntentEvent(
          event.partitionKey,
          event.payload,
          'payment.intent.events.v1',
        );
      } else if (event.aggregateType === 'Payout') {
        // Payouts de Comercio: Publica al tópico payouts.processing.v1 con merchantId como partition key
        await this.kafkaProducer.publishPaymentIntentEvent(
          event.partitionKey,
          event.payload,
          'payouts.processing.v1',
        );
      } else {
        // Error explícito de enrutamiento para aggregateType desconocido / no reconocido
        const errorReason = `UNKNOWN_AGGREGATE_TYPE: ${event.aggregateType}`;
        this.logger.error(`[ROUTING_ERROR] Evento Outbox ${event.id}: ${errorReason}. Abortando publicación.`);
        
        await this.prisma.outboxEvent.update({
          where: { id: event.id },
          data: {
            status: OutboxStatus.ROUTING_ERROR,
            lastError: errorReason,
            updatedAt: new Date(),
          },
        });
        return;
      }

      // Transición exitosa a PUBLISHED
      await this.prisma.outboxEvent.update({
        where: { id: event.id },
        data: {
          status: OutboxStatus.PUBLISHED,
          updatedAt: new Date(),
        },
      });

      this.logger.log(
        `Evento Outbox ${event.id} (${event.aggregateType}: ${event.aggregateId}) publicado exitosamente a Kafka.`,
      );
    } catch (error: any) {
      const nextRetryCount = event.retryCount + 1;
      const errorMessage = error?.message || 'Unknown Kafka publishing error';

      this.logger.warn(
        `Fallo al publicar evento Outbox ${event.id}. Reintento ${nextRetryCount}/${this.MAX_RETRIES}. Error: ${errorMessage}`,
      );

      if (nextRetryCount >= this.MAX_RETRIES) {
        // Marcamos como FAILED tras 5 reintentos para evitar Poison Pills que bloqueen la cola
        await this.prisma.outboxEvent.update({
          where: { id: event.id },
          data: {
            status: OutboxStatus.FAILED,
            retryCount: nextRetryCount,
            lastError: `Max retries exceeded (${this.MAX_RETRIES}). Reason: ${errorMessage}`,
            updatedAt: new Date(),
          },
        });
        this.logger.error(
          `Evento Outbox ${event.id} marcado como FAILED tras exceder el límite de reintentos.`,
        );
      } else {
        // Incrementamos el contador de reintentos
        await this.prisma.outboxEvent.update({
          where: { id: event.id },
          data: {
            retryCount: nextRetryCount,
            lastError: errorMessage,
            updatedAt: new Date(),
          },
        });
      }
    }
  }
}
