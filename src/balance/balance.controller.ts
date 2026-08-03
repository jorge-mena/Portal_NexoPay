import {
  Controller,
  Get,
  Query,
  UseGuards,
  ParseIntPipe,
  DefaultValuePipe,
} from '@nestjs/common';
import { BalanceService } from './balance.service';
import { ApiKeyAuthGuard } from '../core/auth/api-key-auth.guard';
import { CurrentMerchant } from '../core/auth/merchant.decorator';
import type { MerchantContext } from '../core/auth/merchant.decorator';

@Controller('balance')
@UseGuards(ApiKeyAuthGuard)
export class BalanceController {
  constructor(private readonly balanceService: BalanceService) {}

  /**
   * GET /balance
   *
   * Consulta los saldos del merchant autenticado (availableBalance, pendingBalance).
   */
  @Get()
  async getBalance(@CurrentMerchant() merchant: MerchantContext) {
    return this.balanceService.getMerchantBalance(merchant.id);
  }

  /**
   * GET /balance/history (o GET /balance/transactions)
   *
   * Consulta el historial paginado de BalanceTransactions del merchant.
   */
  @Get('history')
  async getHistory(
    @CurrentMerchant() merchant: MerchantContext,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('type') type?: string,
  ) {
    return this.balanceService.getBalanceTransactions(
      merchant.id,
      limit,
      offset,
      type,
    );
  }
}
