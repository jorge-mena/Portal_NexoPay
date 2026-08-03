import { Module } from '@nestjs/common';
import { KafkaProducerService } from './kafka-producer.service';
import { OutboxPublisherService } from './outbox-publisher.service';
import { DatabaseModule } from '../database/database.module';

@Module({
  imports: [DatabaseModule],
  providers: [KafkaProducerService, OutboxPublisherService],
  exports: [KafkaProducerService, OutboxPublisherService],
})
export class MessagingModule {}
