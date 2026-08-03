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
import { RefundsService } from './refunds.service';
import { CreateRefundDto } from './dto/create-refund.dto';
import { ApiKeyAuthGuard } from '../core/auth/api-key-auth.guard';
import { CurrentMerchant } from '../core/auth/merchant.decorator';
import type { MerchantContext } from '../core/auth/merchant.decorator';

@Controller('refunds')
@UseGuards(ApiKeyAuthGuard)
export class RefundsController {
  constructor(private readonly refundsService: RefundsService) {}

  /**
   * POST /refunds
   *
   * Crea un nuevo reembolso parcial o total para un PaymentIntent capturado.
   */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(
    @CurrentMerchant() merchant: MerchantContext,
    @Body() dto: CreateRefundDto,
    @Headers('x-idempotency-key') idempotencyKey?: string,
  ) {
    return this.refundsService.createRefund(merchant.id, dto, idempotencyKey);
  }

  /**
   * GET /refunds
   *
   * Lista los reembolsos del merchant autenticado.
   */
  @Get()
  async findAll(@CurrentMerchant() merchant: MerchantContext) {
    return this.refundsService.listRefundsByMerchant(merchant.id);
  }

  /**
   * GET /refunds/:id
   *
   * Consulta el detalle de un reembolso por ID.
   */
  @Get(':id')
  async findOne(
    @CurrentMerchant() merchant: MerchantContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.refundsService.getRefundById(merchant.id, id);
  }
}
