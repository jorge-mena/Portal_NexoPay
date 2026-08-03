import { Injectable, OnModuleInit, OnModuleDestroy, Logger } from '@nestjs/common';
import { Kafka, Consumer, EachMessagePayload } from 'kafkajs';
import { SettlementService } from './settlement.service';
import { KafkaProducerService } from '../core/messaging/kafka-producer.service';
import { Pacs008JsonPayload } from '../iso20022/iso20022.service';

@Injectable()
export class SettlementConsumer implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SettlementConsumer.name);
  private kafka: Kafka;
  private consumer: Consumer;
  private readonly MAX_INFRA_RETRIES = 5;
  private readonly TOPIC = 'payments.initiation.v1';
  private readonly DLQ_TOPIC = 'payments.initiation.v1.dlq';

  constructor(
    private readonly settlementService: SettlementService,
    private readonly kafkaProducer: KafkaProducerService,
  ) {
    const brokers = (process.env.KAFKA_BROKERS || 'localhost:9092').split(',');
    const clientId = process.env.KAFKA_CLIENT_ID || 'payment-network-engine';

    this.kafka = new Kafka({
      clientId: `${clientId}-settlement-consumer`,
      brokers,
    });

    // Consumidor con commits manuales (autoCommit: false) y grupo dedicado
    this.consumer = this.kafka.consumer({
      groupId: 'payment-settlement-group',
      allowAutoTopicCreation: true,
    });
  }

  async onModuleInit() {
    try {
      await this.consumer.connect();
      await this.consumer.subscribe({ topic: this.TOPIC, fromBeginning: true });
      
      this.logger.log(`Consumidor de Kafka suscrito al tópico: ${this.TOPIC}`);

      await this.consumer.run({
        autoCommit: false, // COMMIT MANUAL OBLIGATORIO
        eachMessage: async (payload: EachMessagePayload) => {
          try {
            await this.handleMessage(payload);
          } catch (unexpectedError: any) {
            this.logger.error(
              `[UNHANDLED_CONSUMER_EXCEPTION] Excepción no controlada en offset ${payload.message.offset}: ${unexpectedError?.message || unexpectedError}. Enrutando a DLQ y comiteando offset para evitar caída del Consumer Group.`,
            );
            const rawVal = payload.message.value?.toString() || '';
            await this.sendToDlq(
              rawVal,
              `CRITICAL_UNHANDLED_ERROR: ${unexpectedError?.message || unexpectedError}`,
              1,
            );
            await this.commitOffset(payload.topic, payload.partition, payload.message.offset.toString());
          }
        },
      });
    } catch (error) {
      this.logger.error('Error al iniciar el Consumidor de Settlement de Kafka', error);
    }
  }

  async onModuleDestroy() {
    try {
      await this.consumer.disconnect();
      this.logger.log('Consumidor de Settlement desconectado limpiamente');
    } catch (error) {
      this.logger.error('Error al desconectar el Consumidor de Settlement', error);
    }
  }

  /**
   * Procesador principal por mensaje con commits manuales y enrutamiento a Dead-Letter Queue (DLQ).
   */
  private async handleMessage({ topic, partition, message }: EachMessagePayload) {
    const offset = message.offset;
    const rawValue = message.value?.toString();
    if (!rawValue) {
      this.logger.warn(`Mensaje vacío recibido en la partición ${partition}, offset ${offset}. Comiteando offset.`);
      await this.commitOffset(topic, partition, offset);
      return;
    }

    let pacs008Payload: Pacs008JsonPayload;

    try {
      pacs008Payload = JSON.parse(rawValue);
      // VALIDACIÓN ESTRUCTURAL DE POISON PILL: Verificar esquema ISO-20022 pacs.008
      if (!pacs008Payload || typeof pacs008Payload !== 'object' || !pacs008Payload.Document?.FIToFICstmrCdtTrf?.CdtTrfTxInf) {
        this.logger.error(
          `[POISON_PILL] Mensaje recibido sin formato pacs.008 bancario (falta CdtTrfTxInf en Document.FIToFICstmrCdtTrf) en offset ${offset}. Remitiendo a DLQ.`,
        );
        await this.sendToDlq(rawValue, 'INVALID_PACS008_STRUCTURE: Missing Document.FIToFICstmrCdtTrf.CdtTrfTxInf property', 0);
        await this.commitOffset(topic, partition, offset);
        return;
      }
    } catch (parseError) {
      // Error de formato / JSON corrupto (Poison Pill irrecuperable)
      this.logger.error(
        `[POISON_PILL] Error deserializando JSON en offset ${offset}. Enviando a DLQ. Error: ${parseError}`,
      );
      await this.sendToDlq(rawValue, 'INVALID_JSON', 0);
      await this.commitOffset(topic, partition, offset);
      return;
    }

    try {
      // 1. Ejecutar liquidación atómica en PostgreSQL
      const result = await this.settlementService.executeSettlement(pacs008Payload);

      // 2. Transacción de base de datos comiteada con éxito (sea SETTLED, REJECTED o ALREADY_PROCESSED)
      this.logger.log(
        `Mensaje en offset ${offset} procesado con estado: ${result.status}. Comiteando offset en Kafka.`,
      );

      // 3. Commit manual del Offset en Kafka tras el éxito de la DB
      await this.commitOffset(topic, partition, offset);

    } catch (infraError: any) {
      // ---------------------------------------------------------------------------------------
      // PERSISTENCIA DE REINTENTOS EN POSTGRESQL (ESTÁNDAR DE ORO FASE 10)
      // ---------------------------------------------------------------------------------------
      const errorMessage = infraError?.message || 'Fallo transitorio de infraestructura en liquidación';
      const endToEndId = pacs008Payload?.Document?.FIToFICstmrCdtTrf?.CdtTrfTxInf?.PmtId?.EndToEndId || '';

      const failureResult = await this.settlementService.recordProcessingFailure(
        endToEndId,
        errorMessage,
        this.MAX_INFRA_RETRIES,
      );

      this.logger.error(
        `[PERSISTENT_RETRY] Fallo transitorio en offset ${offset} (EndToEndId: ${endToEndId} | Intento DB ${failureResult.retryCount}/${this.MAX_INFRA_RETRIES}): ${errorMessage}`,
      );

      if (failureResult.isExceeded) {
        this.logger.error(
          `[DLQ_EXCEEDED] Límite de reintentos (${this.MAX_INFRA_RETRIES}) alcanzado en DB para offset ${offset}. Reenviando a DLQ: ${this.DLQ_TOPIC}`,
        );

        await this.sendToDlq(
          rawValue,
          `MAX_RETRIES_EXCEEDED: ${errorMessage}`,
          failureResult.retryCount,
        );

        // Commit manual del offset original para desbloquear la partición
        await this.commitOffset(topic, partition, offset);
      } else {
        // NACK IMPLÍCITO (NO HACER COMMIT):
        // Re-lanzamos la excepción sin hacer commitOffset. Kafka re-entregará el mismo mensaje.
        throw infraError;
      }
    }
  }

  /**
   * Envía un mensaje envenenado al tópico Dead-Letter Queue (DLQ).
   */
  private async sendToDlq(rawPayload: string, reason: string, retryCount: number) {
    try {
      await this.kafkaProducer.publishPaymentInitiated('dlq-key', {
        dlqTopic: this.DLQ_TOPIC,
        originalPayload: rawPayload,
        reason,
        retryCount,
        failedAt: new Date().toISOString(),
      });
    } catch (dlqError) {
      this.logger.error('Fallo crítico al publicar mensaje en el tópico DLQ', dlqError);
    }
  }

  /**
   * Commit manual del offset en Kafka para la partición dada.
   */
  private async commitOffset(topic: string, partition: number, offset: string) {
    const nextOffset = (BigInt(offset) + BigInt(1)).toString();
    await this.consumer.commitOffsets([
      {
        topic,
        partition,
        offset: nextOffset,
      },
    ]);
  }
}
