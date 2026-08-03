import { Module } from '@nestjs/common';
import { PayoutsController } from './payouts.controller';
import { PayoutsService } from './payouts.service';
import { PayoutProcessingConsumer } from './payout-processing.consumer';
import { WebhookModule } from '../core/webhooks/webhook.module';
import { MetricsModule } from '../core/metrics/metrics.module';

@Module({
  imports: [WebhookModule, MetricsModule],
  controllers: [PayoutsController],
  providers: [PayoutsService, PayoutProcessingConsumer],
  exports: [PayoutsService],
})
export class PayoutsModule {}
