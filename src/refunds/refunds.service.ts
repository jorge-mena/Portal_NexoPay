import {
  Injectable,
  Logger,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../core/database/prisma.service';
import { IdempotencyService } from '../core/idempotency/idempotency.service';
import { WebhookService } from '../core/webhooks/webhook.service';
import { MetricsService } from '../core/metrics/metrics.service';
import {
  PaymentIntent,
  PaymentIntentStatus,
  Refund,
  RefundStatus,
  OutboxStatus,
  BalanceTransactionType,
  Prisma,
} from '@prisma/client';
import { createHash, randomUUID } from 'crypto';
import { CreateRefundDto } from './dto/create-refund.dto';

@Injectable()
export class RefundsService {
  private readonly logger = new Logger(RefundsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotencyService: IdempotencyService,
    private readonly webhookService: WebhookService,
    private readonly metricsService: MetricsService,
  ) {}

  /**
   * Crea un Reembolso (Refund) asociado a un PaymentIntent.
   *
   * PREVENCIÓN DE SOBRE-REEMBOLSO EN CONCURRENCIA:
   * 1. Abre un $transaction atómico en PostgreSQL.
   * 2. Bloquea la tupla pesimista `SELECT ... FOR UPDATE` sobre `"PaymentIntent"`.
   * 3. Calcula la suma de los reembolsos previos exitosos.
   * 4. Valida que `monto_previo + nuevo_monto <= monto_capturado_original`.
   * 5. Crea el registro en `"Refund"`, inserta el `OutboxEvent` (`charge.refunded`)
   *    y encola la notificación Webhook dentro de la misma transacción atómica.
   */
  async createRefund(
    merchantId: string,
    dto: CreateRefundDto,
    idempotencyKey?: string,
  ) {
    if (idempotencyKey) {
      const idempotencyResult = await this.idempotencyService.lockOrFetch(
        idempotencyKey,
        merchantId,
        true,
      );
      if (idempotencyResult.isCached) {
        return idempotencyResult.responseBody;
      }
    }

    try {
      const refund = await this.prisma.$transaction(async (tx) => {
        // 1. Bloqueo de tupla pesimista FOR UPDATE en PaymentIntent
        const lockedIntents = await tx.$queryRaw<PaymentIntent[]>`
          SELECT id, "client_secret" AS "clientSecret", "merchantId", "customerId", "paymentMethodId", amount, currency, status, "captureMethod", "statementDescriptor", "failureReason", "cancellationReason", "retryCount", "lastError", metadata, "createdAt", "updatedAt"
          FROM "PaymentIntent"
          WHERE id = ${dto.paymentIntentId} AND "merchantId" = ${merchantId}
          FOR UPDATE
        `;

        if (!lockedIntents || lockedIntents.length === 0) {
          throw new NotFoundException(
            `PaymentIntent con ID ${dto.paymentIntentId} no encontrado para este merchant`,
          );
        }

        const intent = lockedIntents[0];

        // 2. Verificar que el PaymentIntent esté en estado SUCCEEDED
        if (intent.status !== PaymentIntentStatus.SUCCEEDED) {
          throw new BadRequestException(
            `No es posible reembolsar un PaymentIntent en estado '${intent.status}'. Solo se pueden reembolsar pagos en estado 'SUCCEEDED'.`,
          );
        }

        // 3. Sumar reembolsos previos exitosos sobre este PaymentIntent
        const existingRefunds = await tx.refund.aggregate({
          where: {
            paymentIntentId: intent.id,
            status: RefundStatus.SUCCEEDED,
          },
          _sum: {
            amount: true,
          },
        });

        const totalAlreadyRefunded = existingRefunds._sum.amount || new Prisma.Decimal(0);
        const originalAmount = intent.amount;
        const availableToRefund = originalAmount.minus(totalAlreadyRefunded);

        if (availableToRefund.lessThanOrEqualTo(new Prisma.Decimal(0))) {
          throw new BadRequestException(
            `El PaymentIntent ${intent.id} ya ha sido completamente reembolsado (Monto original: ${originalAmount}, Reembolsado previo: ${totalAlreadyRefunded})`,
          );
        }

        // 4. Determinar monto a reembolsar
        let refundDecimal: Prisma.Decimal;
        if (dto.amount !== undefined && dto.amount !== null) {
          const requestedDecimal = new Prisma.Decimal(dto.amount);
          if (requestedDecimal.lessThan(new Prisma.Decimal(0.5))) {
            throw new BadRequestException('El monto a reembolsar debe ser al menos 0.50');
          }
          if (requestedDecimal.greaterThan(availableToRefund)) {
            throw new BadRequestException(
              `El monto a reembolsar (${dto.amount}) excede el saldo disponible reembolsable (${availableToRefund}). Reembolsado previamente: ${totalAlreadyRefunded}`,
            );
          }
          refundDecimal = requestedDecimal;
        } else {
          // Reembolso total del saldo disponible restante
          refundDecimal = availableToRefund;
        }

        // 5. Crear el registro Refund
        const newRefund = await tx.refund.create({
          data: {
            merchantId,
            paymentIntentId: intent.id,
            amount: refundDecimal,
            currency: intent.currency,
            status: RefundStatus.SUCCEEDED,
            reason: dto.reason || null,
            metadata: dto.metadata ? (dto.metadata as Prisma.InputJsonValue) : Prisma.DbNull,
          },
        });

        // 6. Debitar el balance del comercio atómicamente en PostgreSQL
        await this.applyRefundToMerchantBalance(
          tx,
          merchantId,
          newRefund.id,
          intent.id,
          refundDecimal,
          intent.currency,
        );

        const formattedResponse = this.formatRefundResponse(newRefund);

        // 7. Crear OutboxEvent atómicamente
        await tx.outboxEvent.create({
          data: {
            aggregateType: 'Refund',
            aggregateId: newRefund.id,
            eventType: 'charge.refunded',
            partitionKey: merchantId,
            payload: formattedResponse,
            status: OutboxStatus.PENDING_PUBLISH,
          },
        });

        // 7. Encolar Webhook para merchant dentro de la misma transacción
        await this.webhookService.enqueueNotificationForMerchant(
          merchantId,
          newRefund.id,
          'charge.refunded',
          formattedResponse,
          tx,
        );

        return newRefund;
      });

      const response = this.formatRefundResponse(refund);

      if (idempotencyKey) {
        await this.idempotencyService.completeKey(idempotencyKey, 201, response);
      }

      this.logger.log(
        `[REFUND_CREATED] id=${refund.id}, paymentIntentId=${refund.paymentIntentId}, amount=${refund.amount}`,
      );

      return response;
    } catch (error) {
      if (idempotencyKey) {
        await this.idempotencyService.failKey(idempotencyKey);
      }
      throw error;
    }
  }

  /**
   * Consulta los reembolsos de un merchant o un refund específico.
   */
  async getRefundById(merchantId: string, id: string) {
    const refund = await this.prisma.refund.findFirst({
      where: { id, merchantId },
    });

    if (!refund) {
      throw new NotFoundException(`Refund con ID ${id} no encontrado para este merchant`);
    }

    return this.formatRefundResponse(refund);
  }

  async listRefundsByMerchant(merchantId: string) {
    const refunds = await this.prisma.refund.findMany({
      where: { merchantId },
      orderBy: { createdAt: 'desc' },
    });

    return refunds.map((r) => this.formatRefundResponse(r));
  }

  private formatRefundResponse(refund: Refund) {
    return {
      id: refund.id,
      object: 'refund',
      paymentIntentId: refund.paymentIntentId,
      amount: Number(refund.amount),
      currency: refund.currency,
      status: refund.status.toLowerCase(),
      reason: refund.reason,
      metadata: refund.metadata,
      createdAt: refund.createdAt,
      updatedAt: refund.updatedAt,
    };
  }

  /**
   * Aplica el débito de balance al comercio al emitir un reembolso.
   *
   * DECISIÓN DE NEGOCIO SOBRE COMISIONES EN REEMBOLSOS (MODELO STRIPE STANDARD):
   * La plataforma NO devuelve la comisión cobrada inicialmente (2.9% + $0.30).
   * El comercio absorbe el costo de la tarifa original. Por lo tanto:
   * - amount: monto del reembolso solicitado (refundAmount)
   * - fee: 0 (PlatformRevenue se mantiene intacto)
   * - net: -refundAmount (se debita del balance del comercio el monto bruto reembolsado)
   */
  private async applyRefundToMerchantBalance(
    tx: Prisma.TransactionClient,
    merchantId: string,
    refundId: string,
    intentId: string,
    refundAmount: Prisma.Decimal,
    currency: string,
  ) {
    // 1. Garantizar existencia de MerchantBalance
    await tx.$executeRaw`
      INSERT INTO "MerchantBalance" (id, "merchantId", "availableBalance", "pendingBalance", currency, "createdAt", "updatedAt")
      VALUES (${randomUUID()}, ${merchantId}, 0, 0, ${currency}, NOW(), NOW())
      ON CONFLICT ("merchantId") DO NOTHING
    `;

    // 2. Lock FOR UPDATE sobre MerchantBalance
    const balances = await tx.$queryRaw<Array<{ id: string; availableBalance: Prisma.Decimal; pendingBalance: Prisma.Decimal }>>`
      SELECT id, "availableBalance", "pendingBalance"
      FROM "MerchantBalance"
      WHERE "merchantId" = ${merchantId}
      FOR UPDATE
    `;

    if (!balances || balances.length === 0) {
      throw new NotFoundException(
        `Imposible obtener o inicializar el balance para el merchant ${merchantId} durante el reembolso.`,
      );
    }

    const currentBalance = balances[0];

    // Debitar del pendingBalance (o disponible si el pendiente no alcanza)
    let newPending = currentBalance.pendingBalance.minus(refundAmount);
    let newAvailable = currentBalance.availableBalance;

    if (newPending.lessThan(new Prisma.Decimal(0))) {
      newAvailable = currentBalance.availableBalance.plus(newPending); // newPending es negativo
      newPending = new Prisma.Decimal(0);
    }

    await tx.merchantBalance.update({
      where: { merchantId },
      data: {
        pendingBalance: newPending,
        availableBalance: newAvailable,
        updatedAt: new Date(),
      },
    });

    const netRefund = refundAmount.negated();

    // Crear BalanceTransaction (type: REFUND)
    await tx.balanceTransaction.create({
      data: {
        merchantId,
        type: BalanceTransactionType.REFUND,
        amount: refundAmount,
        fee: new Prisma.Decimal(0), // La plataforma NO devuelve su tarifa retenida
        net: netRefund,
        currency,
        balanceAfter: newPending.plus(newAvailable),
        paymentIntentId: intentId,
        refundId,
        description: `Refund for PaymentIntent ${intentId}`,
      },
    });
  }
}
