import {
  Controller,
  Post,
  Get,
  Body,
  Param,
  Query,
  Headers,
  HttpCode,
  HttpStatus,
  UseGuards,
  ParseUUIDPipe,
  ParseIntPipe,
  DefaultValuePipe,
} from '@nestjs/common';
import { PaymentIntentStatus } from '@prisma/client';
import { PaymentIntentsService } from './payment-intents.service';
import { CreatePaymentIntentDto } from './dto/create-payment-intent.dto';
import { ConfirmPaymentIntentDto } from './dto/confirm-payment-intent.dto';
import { CapturePaymentIntentDto } from './dto/capture-payment-intent.dto';
import { ApiKeyAuthGuard } from '../core/auth/api-key-auth.guard';
import { ClientSecretOrApiKeyGuard } from '../core/auth/client-secret-or-api-key.guard';
import { CurrentMerchant } from '../core/auth/merchant.decorator';
import type { MerchantContext } from '../core/auth/merchant.decorator';

@Controller('payment_intents')
export class PaymentIntentsController {
  constructor(private readonly paymentIntentsService: PaymentIntentsService) {}

  /**
   * POST /payment_intents
   *
   * Crea un nuevo PaymentIntent. Retorna por ÚNICA vez el `client_secret`.
   * Protegido estrictamente con ApiKeyAuthGuard (secret key / servidor a servidor o dashboard).
   */
  @Post()
  @UseGuards(ApiKeyAuthGuard)
  @HttpCode(HttpStatus.CREATED)
  async create(
    @CurrentMerchant() merchant: MerchantContext,
    @Body() dto: CreatePaymentIntentDto,
    @Headers('x-idempotency-key') idempotencyKey?: string,
  ) {
    return this.paymentIntentsService.createPaymentIntent(
      merchant.id,
      dto,
      idempotencyKey,
    );
  }

  /**
   * POST /payment_intents/:id/confirm
   *
   * Confirma un PaymentIntent existente y dispara la autorización asíncrona vía Outbox/Kafka.
   * Permite autorización mediante Secret Key o mediante el `client_secret` desde el navegador del cliente final.
   */
  @Post(':id/confirm')
  @UseGuards(ClientSecretOrApiKeyGuard)
  @HttpCode(HttpStatus.OK)
  async confirm(
    @CurrentMerchant() merchant: MerchantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto?: ConfirmPaymentIntentDto,
    @Headers('x-idempotency-key') idempotencyKey?: string,
  ) {
    return this.paymentIntentsService.confirmPaymentIntent(
      merchant.id,
      id,
      idempotencyKey,
      dto?.paymentMethodToken,
    );
  }

  /**
   * POST /payment_intents/:id/capture
   *
   * Captura manualmente un PaymentIntent en estado REQUIRES_CAPTURE.
   * Exclusivo para administradores de comercio (ApiKeyAuthGuard).
   */
  @Post(':id/capture')
  @UseGuards(ApiKeyAuthGuard)
  @HttpCode(HttpStatus.OK)
  async capture(
    @CurrentMerchant() merchant: MerchantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto?: CapturePaymentIntentDto,
    @Headers('x-idempotency-key') idempotencyKey?: string,
  ) {
    return this.paymentIntentsService.capturePaymentIntent(
      merchant.id,
      id,
      dto?.amountToCapture,
      idempotencyKey,
    );
  }

  /**
   * GET /payment_intents
   *
   * Consulta paginada de PaymentIntents para el merchant autenticado.
   * Exclusivo para administradores (ApiKeyAuthGuard). Omite sistemáticamente el client_secret por seguridad.
   */
  @Get()
  @UseGuards(ApiKeyAuthGuard)
  async findAll(
    @CurrentMerchant() merchant: MerchantContext,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('status') status?: PaymentIntentStatus,
  ) {
    return this.paymentIntentsService.listPaymentIntents(
      merchant.id,
      limit,
      offset,
      status,
    );
  }

  /**
   * GET /payment_intents/:id
   *
   * Consulta el estado de un PaymentIntent por ID (para polling en Checkout web o consulta de servidor).
   * Admite autenticación por client_secret o Secret Key.
   */
  @Get(':id')
  @UseGuards(ClientSecretOrApiKeyGuard)
  async findOne(
    @CurrentMerchant() merchant: MerchantContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.paymentIntentsService.getPaymentIntentById(merchant.id, id);
  }
}
