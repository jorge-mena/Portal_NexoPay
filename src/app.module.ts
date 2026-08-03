import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { DatabaseModule } from './core/database/database.module';
import { IdempotencyModule } from './core/idempotency/idempotency.module';
import { WebhookModule } from './core/webhooks/webhook.module';
import { CustomThrottlerModule } from './core/throttler/throttler-custom.module';
import { MetricsModule } from './core/metrics/metrics.module';
import { ReconciliationModule } from './core/reconciliation/reconciliation.module';
import { AuthModule } from './core/auth/auth.module';
import { AccountsModule } from './accounts/accounts.module';
import { TransactionsModule } from './transactions/transactions.module';
import { Iso20022Module } from './iso20022/iso20022.module';
import { MessagingModule } from './core/messaging/messaging.module';
import { HarnessModule } from './harness/harness.module';
import { VaultModule } from './vault/vault.module';
import { MerchantsModule } from './merchants/merchants.module';
import { CustomersModule } from './customers/customers.module';
import { PaymentIntentsModule } from './payment-intents/payment-intents.module';
import { RefundsModule } from './refunds/refunds.module';
import { PayoutsModule } from './payouts/payouts.module';
import { BalanceModule } from './balance/balance.module';

@Module({
  imports: [
    ScheduleModule.forRoot(),
    DatabaseModule,
    IdempotencyModule,
    CustomThrottlerModule,
    MetricsModule,
    WebhookModule,
    ReconciliationModule,
    AuthModule,
    // AccountsModule, -> DESCONECTADO (Dominio Bancario Legacy)
    // TransactionsModule, -> DESCONECTADO DEL ARRANQUE DIRECTO DE LA APLICACIÓN (OPCIÓN B)
    Iso20022Module,
    MessagingModule,
    // HarnessModule, -> DESCONECTADO (Test Harness Legacy - Opción A)
    VaultModule,
    MerchantsModule,
    CustomersModule,
    PaymentIntentsModule,
    RefundsModule,
    PayoutsModule,
    BalanceModule,
  ],
})
export class AppModule {}
