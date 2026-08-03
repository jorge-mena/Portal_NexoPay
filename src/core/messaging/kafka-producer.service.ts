import { Injectable, OnModuleInit, OnModuleDestroy, Logger } from '@nestjs/common';
import { Kafka, Producer, RecordMetadata } from 'kafkajs';

@Injectable()
export class KafkaProducerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(KafkaProducerService.name);
  private kafka: Kafka;
  private producer: Producer;

  constructor() {
    const brokers = (process.env.KAFKA_BROKERS || 'localhost:9092').split(',');
    const clientId = process.env.KAFKA_CLIENT_ID || 'payment-network-engine';

    this.kafka = new Kafka({
      clientId,
      brokers,
    });

    // Productor de Kafka con idempotencia estricta y acks='all' (-1)
    this.producer = this.kafka.producer({
      idempotent: true,
      maxInFlightRequests: 1, // Requerido para mantener el orden exacto de mensajes por partición cuando idempotencia está activa
    });
  }

  async onModuleInit() {
    try {
      await this.producer.connect();
      this.logger.log('Productor de Kafka conectado exitosamente');
    } catch (error) {
      this.logger.error('Error al conectar el productor de Kafka', error);
    }
  }

  async onModuleDestroy() {
    try {
      await this.producer.disconnect();
      this.logger.log('Productor de Kafka desconectado limpiamente');
    } catch (error) {
      this.logger.error('Error al desconectar el productor de Kafka', error);
    }
  }

  /**
   * Publica un evento de intencionalidad de pago a Kafka.
   * Se utiliza el accountId de origen como Partition Key para garantizar
   * ordenamiento estricto por cuenta dentro del tópico de Kafka.
   */
  async publishPaymentInitiated(
    partitionKeyAccountId: string,
    payload: any,
  ): Promise<RecordMetadata[]> {
    const topic = 'payments.initiation.v1';

    return this.producer.send({
      topic,
      acks: -1, // Equivalente a acks: 'all'
      messages: [
        {
          key: partitionKeyAccountId, // Partition Key por Cuenta Origen
          value: JSON.stringify(payload),
          timestamp: Date.now().toString(),
        },
      ],
    });
  }

  /**
   * Publica un evento de PaymentIntent a Kafka para la pasarela de pagos.
   * Se utiliza merchantId como Partition Key para garantizar orden estricto por comercio.
   */
  async publishPaymentIntentEvent(
    merchantId: string,
    payload: any,
    topic = 'payment.intent.events.v1',
  ): Promise<RecordMetadata[]> {
    return this.producer.send({
      topic,
      acks: -1, // acks='all'
      messages: [
        {
          key: merchantId, // Partition Key por MerchantID
          value: JSON.stringify(payload),
          timestamp: Date.now().toString(),
        },
      ],
    });
  }
}
