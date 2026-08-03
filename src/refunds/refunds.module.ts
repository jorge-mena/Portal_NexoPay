import { Module } from '@nestjs/common';
import { RefundsController } from './refunds.controller';
import { RefundsService } from './refunds.service';
import { WebhookModule } from '../core/webhooks/webhook.module';
import { MetricsModule } from '../core/metrics/metrics.module';

@Module({
  imports: [WebhookModule, MetricsModule],
  controllers: [RefundsController],
  providers: [RefundsService],
  exports: [RefundsService],
})
export class RefundsModule {}
