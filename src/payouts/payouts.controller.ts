import {
  Controller,
  Post,
  Get,
  Body,
  Param,
  Headers,
  HttpCode,
  HttpStatus,
  UseGuards,
  ParseUUIDPipe,
} from '@nestjs/common';
import { PayoutsService } from './payouts.service';
import { CreatePayoutDto } from './dto/create-payout.dto';
import { ApiKeyAuthGuard } from '../core/auth/api-key-auth.guard';
import { CurrentMerchant } from '../core/auth/merchant.decorator';
import type { MerchantContext } from '../core/auth/merchant.decorator';

@Controller('payouts')
@UseGuards(ApiKeyAuthGuard)
export class PayoutsController {
  constructor(private readonly payoutsService: PayoutsService) {}

  /**
   * POST /payouts
   *
   * Crea una solicitud de retiro de fondos (Payout) para el comercio autenticado.
   * Debita el availableBalance inmediatamente para prevenir retiros simultáneos superpuestos.
   */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(
    @CurrentMerchant() merchant: MerchantContext,
    @Body() dto: CreatePayoutDto,
    @Headers('x-idempotency-key') idempotencyKey?: string,
  ) {
    return this.payoutsService.createPayout(merchant.id, dto, idempotencyKey);
  }

  /**
   * GET /payouts
   *
   * Lista los payouts del comercio autenticado.
   */
  @Get()
  async findAll(@CurrentMerchant() merchant: MerchantContext) {
    return this.payoutsService.listPayoutsByMerchant(merchant.id);
  }

  /**
   * GET /payouts/:id
   *
   * Consulta el detalle de un Payout por ID.
   */
  @Get(':id')
  async findOne(
    @CurrentMerchant() merchant: MerchantContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.payoutsService.getPayoutById(merchant.id, id);
  }
}
