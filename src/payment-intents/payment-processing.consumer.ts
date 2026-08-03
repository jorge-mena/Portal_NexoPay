import { Injectable, OnModuleInit, OnModuleDestroy, Logger } from '@nestjs/common';
import { Kafka, Consumer, EachMessagePayload } from 'kafkajs';
import { PaymentIntentsService } from './payment-intents.service';
import { KafkaProducerService } from '../core/messaging/kafka-producer.service';

@Injectable()
export class PaymentProcessingConsumer implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PaymentProcessingConsumer.name);
  private kafka: Kafka;
  private consumer: Consumer;
  private readonly MAX_INFRA_RETRIES = 5;
  private readonly TOPIC = 'payment.intent.events.v1';
  private readonly DLQ_TOPIC = 'payment.intent.events.v1.dlq';

  constructor(
    private readonly paymentIntentsService: PaymentIntentsService,
    private readonly kafkaProducer: KafkaProducerService,
  ) {
    const brokers = (process.env.KAFKA_BROKERS || 'localhost:9092').split(',');
    const clientId = process.env.KAFKA_CLIENT_ID || 'payment-network-engine';

    this.kafka = new Kafka({
      clientId: `${clientId}-intent-consumer`,
      brokers,
    });

    // Consumidor con commits manuales (autoCommit: false) y grupo dedicado por merchant partition key
    this.consumer = this.kafka.consumer({
      groupId: 'payment-intent-processing-group',
      allowAutoTopicCreation: true,
    });
  }

  async onModuleInit() {
    try {
      await this.consumer.connect();
      await this.consumer.subscribe({ topic: this.TOPIC, fromBeginning: true });

      this.logger.log(`Consumidor de PaymentIntents suscrito al tópico: ${this.TOPIC}`);

      await this.consumer.run({
        autoCommit: false, // COMMIT MANUAL OBLIGATORIO POST-DB COMMIT
        eachMessage: async (payload: EachMessagePayload) => {
          await this.handleMessage(payload);
        },
      });
    } catch (error) {
      this.logger.error('Error al iniciar el Consumidor de PaymentIntents de Kafka', error);
    }
  }

  async onModuleDestroy() {
    try {
      await this.consumer.disconnect();
      this.logger.log('Consumidor de PaymentIntents desconectado limpiamente');
    } catch (error) {
      this.logger.error('Error al desconectar el Consumidor de PaymentIntents', error);
    }
  }

  private async handleMessage({ topic, partition, message }: EachMessagePayload) {
    const offset = message.offset;
    const rawValue = message.value?.toString();

    if (!rawValue) {
      this.logger.warn(`Mensaje vacío en la partición ${partition}, offset ${offset}. Comiteando offset.`);
      await this.commitOffset(topic, partition, offset);
      return;
    }

    let payload: { paymentIntentId: string; merchantId: string };

    try {
      payload = JSON.parse(rawValue);
    } catch (parseError) {
      this.logger.error(
        `[POISON_PILL] Error deserializando JSON en offset ${offset}. Enviando a DLQ. Error: ${parseError}`,
      );
      await this.sendToDlq(rawValue, 'INVALID_JSON', 0);
      await this.commitOffset(topic, partition, offset);
      return;
    }

    try {
      // 1. Ejecutar procesamiento de autorización pesimista en DB
      const result = await this.paymentIntentsService.processAuthorizationFromConsumer(
        payload.paymentIntentId,
        payload.merchantId,
      );

      this.logger.log(
        `[CONSUMER_SUCCESS] Intent ${payload.paymentIntentId} (Offset ${offset}) procesado: ${result.status}`,
      );

      // 2. Commit manual del offset en Kafka tras el éxito de la transacción de DB
      await this.commitOffset(topic, partition, offset);
    } catch (infraError: any) {
      const errorMessage = infraError?.message || 'Fallo transitorio de infraestructura';

      // Persistencia del contador de reintentos en PostgreSQL (sobrevive crashes y rebalances K8s)
      const failureResult = await this.paymentIntentsService.recordProcessingFailure(
        payload.paymentIntentId,
        errorMessage,
        this.MAX_INFRA_RETRIES,
      );

      this.logger.error(
        `[PERSISTENT_RETRY] Fallo transitorio en offset ${offset} (Intento DB ${failureResult.retryCount}/${this.MAX_INFRA_RETRIES}): ${errorMessage}`,
      );

      if (failureResult.isExceeded) {
        this.logger.error(
          `[DLQ_EXCEEDED] Límite de reintentos alcanzado para PaymentIntent ${payload.paymentIntentId}. Reenviando a DLQ: ${this.DLQ_TOPIC}`,
        );

        await this.sendToDlq(
          rawValue,
          `MAX_RETRIES_EXCEEDED: ${errorMessage}`,
          failureResult.retryCount,
        );

        await this.commitOffset(topic, partition, offset);
      } else {
        // NACK implícito para que Kafka re-entregue el mensaje
        throw infraError;
      }
    }
  }

  private async sendToDlq(rawPayload: string, reason: string, retryCount: number) {
    try {
      await this.kafkaProducer.publishPaymentIntentEvent(
        'dlq-merchant',
        {
          dlqTopic: this.DLQ_TOPIC,
          originalPayload: rawPayload,
          reason,
          retryCount,
          failedAt: new Date().toISOString(),
        },
        this.DLQ_TOPIC,
      );
    } catch (dlqError) {
      this.logger.error('Fallo crítico al publicar mensaje en DLQ de PaymentIntents', dlqError);
    }
  }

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
