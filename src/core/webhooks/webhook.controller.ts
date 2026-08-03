import {
  Controller,
  Post,
  Get,
  Body,
  Param,
  HttpCode,
  HttpStatus,
  ParseUUIDPipe,
  UseGuards,
} from '@nestjs/common';
import { WebhookService } from './webhook.service';
import { RegisterWebhookDto } from './dto/register-webhook.dto';
import { PrismaService } from '../database/prisma.service';
import { ApiKeyAuthGuard } from '../auth/api-key-auth.guard';
import { CurrentMerchant } from '../auth/merchant.decorator';
import type { MerchantContext } from '../auth/merchant.decorator';

/**
 * Controlador de webhooks protegido por ApiKeyAuthGuard.
 *
 * AISLAMIENTO MULTI-TENANT:
 * - El merchantId se obtiene EXCLUSIVAMENTE del contexto autenticado (@CurrentMerchant),
 *   NUNCA del body ni del query.
 * - Un comercio no puede registrar ni listar webhooks de otro comercio.
 *
 * DEUDA TÉCNICA (documentada):
 * - El campo WebhookEndpoint.accountId quedó como opcional por compatibilidad con la Fase 6
 *   (transferencias cuenta-a-cuenta). En el modelo Stripe-like, los webhooks se vinculan
 *   al merchantId, no al accountId. El campo accountId se deprecará cuando se complete
 *   la migración completa del dominio de negocio.
 */
@Controller('webhooks')
@UseGuards(ApiKeyAuthGuard)
export class WebhookController {
  constructor(
    private readonly webhookService: WebhookService,
    private readonly prisma: PrismaService,
  ) {}

  /**
   * POST /webhooks/endpoints
   *
   * Registra un endpoint de webhook para el merchant autenticado.
   * El merchantId se extrae del guard, NO del body.
   */
  @Post('endpoints')
  @HttpCode(HttpStatus.CREATED)
  async registerEndpoint(
    @CurrentMerchant() merchant: MerchantContext,
    @Body() dto: RegisterWebhookDto,
  ) {
    return this.webhookService.registerEndpointForMerchant(
      merchant.id,
      dto.url,
      dto.secret,
    );
  }

  /**
   * GET /webhooks/endpoints
   *
   * Lista los endpoints de webhook del merchant autenticado.
   */
  @Get('endpoints')
  async listEndpoints(@CurrentMerchant() merchant: MerchantContext) {
    const endpoints = await this.prisma.webhookEndpoint.findMany({
      where: { merchantId: merchant.id },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        url: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
        merchantId: true,
      },
    });
    // Al igual que la secretKey de comercio y el client_secret del intent, el secreto HMAC
    // solo se entrega en el POST de creación y se excluye/enmascera en consultas posteriores
    return endpoints.map((ep) => ({
      ...ep,
      secret: 'whsec_••••••••••••••••••••••••',
    }));
  }

  /**
   * GET /webhooks/logs
   *
   * Lista todos los delivery logs de webhooks pertenecientes a cualquier endpoint del merchant autenticado.
   */
  @Get('logs')
  async getAllDeliveryLogs(@CurrentMerchant() merchant: MerchantContext) {
    return this.prisma.webhookDeliveryLog.findMany({
      where: {
        endpoint: {
          merchantId: merchant.id,
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  /**
   * GET /webhooks/logs/:endpointId
   *
   * Lista los delivery logs de un endpoint específico.
   * Verifica que el endpoint pertenezca al merchant autenticado.
   */
  @Get('logs/:endpointId')
  async getDeliveryLogs(
    @CurrentMerchant() merchant: MerchantContext,
    @Param('endpointId', ParseUUIDPipe) endpointId: string,
  ) {
    // Verificar que el endpoint pertenece al merchant autenticado
    const endpoint = await this.prisma.webhookEndpoint.findFirst({
      where: {
        id: endpointId,
        merchantId: merchant.id,
      },
    });

    if (!endpoint) {
      return [];
    }

    return this.prisma.webhookDeliveryLog.findMany({
      where: { endpointId },
      orderBy: { createdAt: 'desc' },
    });
  }
}
