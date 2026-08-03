import { Injectable, OnModuleInit, OnModuleDestroy, Logger } from '@nestjs/common';
import { Kafka, Consumer, EachMessagePayload } from 'kafkajs';
import { PayoutsService } from './payouts.service';

@Injectable()
export class PayoutProcessingConsumer implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PayoutProcessingConsumer.name);
  private kafka: Kafka;
  private consumer: Consumer;
  private readonly TOPIC = 'payouts.processing.v1';

  constructor(private readonly payoutsService: PayoutsService) {
    const brokers = (process.env.KAFKA_BROKERS || 'localhost:9092').split(',');
    const clientId = process.env.KAFKA_CLIENT_ID || 'payment-network-engine';

    this.kafka = new Kafka({
      clientId: `${clientId}-payout-consumer`,
      brokers,
    });

    this.consumer = this.kafka.consumer({
      groupId: 'payout-processing-group',
      allowAutoTopicCreation: true,
    });
  }

  async onModuleInit() {
    try {
      await this.consumer.connect();
      await this.consumer.subscribe({ topic: this.TOPIC, fromBeginning: true });

      this.logger.log(`Consumidor de Payouts suscrito al tópico: ${this.TOPIC}`);

      await this.consumer.run({
        autoCommit: false,
        eachMessage: async (payload: EachMessagePayload) => {
          await this.handleMessage(payload);
        },
      });
    } catch (error) {
      this.logger.error('Error al iniciar el Consumidor de Payouts de Kafka', error);
    }
  }

  async onModuleDestroy() {
    try {
      await this.consumer.disconnect();
      this.logger.log('Consumidor de Payouts desconectado limpiamente');
    } catch (error) {
      this.logger.error('Error al desconectar el Consumidor de Payouts', error);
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

    let payload: { id: string; merchantId?: string };

    try {
      payload = JSON.parse(rawValue);
    } catch (parseError) {
      this.logger.error(`[POISON_PILL] JSON inválido en Payout consumer offset ${offset}. Comiteando.`);
      await this.commitOffset(topic, partition, offset);
      return;
    }

    try {
      const payoutId = payload.id;
      if (payoutId) {
        await this.payoutsService.processPayoutFromConsumer(payoutId);
      }
      await this.commitOffset(topic, partition, offset);
    } catch (infraError) {
      this.logger.error(`Error procesando Payout en offset ${offset}`, infraError);
      throw infraError;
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
