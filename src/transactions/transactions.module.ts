import { Module } from '@nestjs/common';
import { TransactionsController } from './transactions.controller';
import { TransactionsService } from './transactions.service';
import { SettlementService } from './settlement.service';
// import { SettlementConsumer } from './settlement.consumer'; // RETIRADO EN OPCIÓN B (DOMINIO BANCARIO LEGACY)
import { AccountsModule } from '../accounts/accounts.module';
import { Iso20022Module } from '../iso20022/iso20022.module';
import { MessagingModule } from '../core/messaging/messaging.module';
import { MetricsModule } from '../core/metrics/metrics.module';

@Module({
  imports: [AccountsModule, Iso20022Module, MessagingModule, MetricsModule],
  controllers: [TransactionsController],
  providers: [
    TransactionsService,
    SettlementService,
    // SettlementConsumer fue removido de los providers activos por decisión de Retiro Definitivo (Opción B).
    // Ningún consumidor de liquidación legacy se suscribirá al tópico de Kafka en el arranque.
  ],
  exports: [TransactionsService, SettlementService],
})
export class TransactionsModule {}
