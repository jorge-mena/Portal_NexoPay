import { Module, Global } from '@nestjs/common';
import { HttpModule } from '@nestjs/axios';
import { WebhookService } from './webhook.service';
import { WebhookPollerService } from './webhook-poller.service';
import { WebhookController } from './webhook.controller';

@Global()
@Module({
  imports: [HttpModule],
  controllers: [WebhookController],
  providers: [WebhookService, WebhookPollerService],
  exports: [WebhookService],
})
export class WebhookModule {}
