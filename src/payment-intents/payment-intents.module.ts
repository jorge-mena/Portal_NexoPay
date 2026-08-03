import { Module } from '@nestjs/common';
import { PaymentIntentsController } from './payment-intents.controller';
import { PaymentIntentsService } from './payment-intents.service';
import { PaymentProcessingConsumer } from './payment-processing.consumer';
import { VaultModule } from '../vault/vault.module';
import { WebhookModule } from '../core/webhooks/webhook.module';
import { MetricsModule } from '../core/metrics/metrics.module';
import { MessagingModule } from '../core/messaging/messaging.module';

@Module({
  imports: [VaultModule, WebhookModule, MetricsModule, MessagingModule],
  controllers: [PaymentIntentsController],
  providers: [PaymentIntentsService, PaymentProcessingConsumer],
  exports: [PaymentIntentsService],
})
export class PaymentIntentsModule {}
