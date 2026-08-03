import { Module } from '@nestjs/common';
import { HarnessController } from './harness.controller';
import { HarnessService } from './harness.service';
import { AccountsModule } from '../accounts/accounts.module';
import { TransactionsModule } from '../transactions/transactions.module';

@Module({
  imports: [AccountsModule, TransactionsModule],
  controllers: [HarnessController],
  providers: [HarnessService],
})
export class HarnessModule {}
