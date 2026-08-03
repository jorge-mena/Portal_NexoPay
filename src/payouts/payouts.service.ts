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
  Payout,
  PayoutStatus,
  BalanceTransactionType,
  OutboxStatus,
  Prisma,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import { CreatePayoutDto } from './dto/create-payout.dto';

@Injectable()
export class PayoutsService {
  private readonly logger = new Logger(PayoutsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotencyService: IdempotencyService,
    private readonly webhookService: WebhookService,
    private readonly metricsService: MetricsService,
  ) {}

  /**
   * Crea una solicitud de Payout (retiro de fondos).
   *
   * PREVENCIÓN DE SOLICITUDES SUPERPUESTAS:
   * 1. Bloquea pesimistamente el MerchantBalance (`SELECT ... FOR UPDATE`).
   * 2. Valida que `amount <= availableBalance` usando métodos Decimal nativos.
   * 3. Debita el `availableBalance` inmediatamente al crear la solicitud en estado `PENDING`.
   * 4. Crea el registro `Payout`, `BalanceTransaction` (PAYOUT) y `OutboxEvent` (`payout.created`)
   *    dentro de la misma transacción atómica de PostgreSQL.
   */
  async createPayout(
    merchantId: string,
    dto: CreatePayoutDto,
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
      const payout = await this.prisma.$transaction(async (tx) => {
        // 1. Garantizar existencia de MerchantBalance
        await tx.$executeRaw`
          INSERT INTO "MerchantBalance" (id, "merchantId", "availableBalance", "pendingBalance", currency, "createdAt", "updatedAt")
          VALUES (${randomUUID()}, ${merchantId}, 0, 0, 'USD', NOW(), NOW())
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
            `Imposible obtener el balance para el merchant ${merchantId} durante el payout.`,
          );
        }

        const currentBalance = balances[0];

        // 3. Determinar monto a retirar
        let payoutDecimal: Prisma.Decimal;
        if (dto.amount !== undefined && dto.amount !== null) {
          payoutDecimal = new Prisma.Decimal(dto.amount);
        } else {
          payoutDecimal = currentBalance.availableBalance;
        }

        // 4. Validaciones de monto usando métodos Decimal nativos
        if (payoutDecimal.lessThan(new Prisma.Decimal(0.5))) {
          throw new BadRequestException('El monto mínimo para solicitar un payout es 0.50');
        }

        if (payoutDecimal.greaterThan(currentBalance.availableBalance)) {
          throw new BadRequestException(
            `El monto solicitado (${payoutDecimal}) excede el saldo disponible actual (${currentBalance.availableBalance}).`,
          );
        }

        // 5. Débito inmediato de availableBalance
        const newAvailable = currentBalance.availableBalance.minus(payoutDecimal);
        await tx.merchantBalance.update({
          where: { merchantId },
          data: {
            availableBalance: newAvailable,
            updatedAt: new Date(),
          },
        });

        // 6. Crear el registro Payout en estado PENDING
        const destination = dto.destinationDescription || 'Cuenta bancaria simulada ****1234';
        const newPayout = await tx.payout.create({
          data: {
            merchantId,
            amount: payoutDecimal,
            currency: 'USD',
            status: PayoutStatus.PENDING,
            destinationDescription: destination,
          },
        });

        // 7. Crear el asiento BalanceTransaction (type: PAYOUT)
        await tx.balanceTransaction.create({
          data: {
            merchantId,
            type: BalanceTransactionType.PAYOUT,
            amount: payoutDecimal,
            fee: new Prisma.Decimal(0),
            net: payoutDecimal.negated(),
            currency: 'USD',
            balanceAfter: newAvailable.plus(currentBalance.pendingBalance),
            payoutId: newPayout.id,
            description: `Payout request to ${destination}`,
          },
        });

        const formattedResponse = this.formatPayoutResponse(newPayout);

        // 8. Crear OutboxEvent atómicamente
        await tx.outboxEvent.create({
          data: {
            aggregateType: 'Payout',
            aggregateId: newPayout.id,
            eventType: 'payout.created',
            partitionKey: merchantId,
            payload: formattedResponse,
            status: OutboxStatus.PENDING_PUBLISH,
          },
        });

        // 9. Encolar Webhook atómicamente
        await this.webhookService.enqueueNotificationForMerchant(
          merchantId,
          newPayout.id,
          'payout.created',
          formattedResponse,
          tx,
        );

        return newPayout;
      });

      const response = this.formatPayoutResponse(payout);

      if (idempotencyKey) {
        await this.idempotencyService.completeKey(idempotencyKey, 201, response);
      }

      this.logger.log(
        `[PAYOUT_CREATED] id=${payout.id}, merchantId=${payout.merchantId}, amount=${payout.amount}, status=PENDING`,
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
   * Procesamiento asíncrono del Payout ejecutado por Kafka Consumer.
   *
   * PROTECCIÓN ANTI-REBALANCE & ATOMICIDAD:
   * - Bloqueo pesimista `SELECT ... FOR UPDATE` sobre la fila `"Payout"`.
   * - Simulación determinística: Si amount === 99.99, el payout falla.
   * - En caso de fallo: Revierte el débito añadiendo el monto de vuelta a `availableBalance`
   *   e insertando un BalanceTransaction de tipo `ADJUSTMENT`.
   */
  async processPayoutFromConsumer(payoutId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      // 1. Lock pesimista FOR UPDATE en Payout
      const lockedPayouts = await tx.$queryRaw<Payout[]>`
        SELECT id, "merchantId", amount, currency, status, "destinationDescription", "failureReason", "createdAt", "updatedAt"
        FROM "Payout"
        WHERE id = ${payoutId}
        FOR UPDATE
      `;

      if (!lockedPayouts || lockedPayouts.length === 0) {
        this.logger.warn(`Payout con ID ${payoutId} no encontrado para procesamiento.`);
        return;
      }

      const payout = lockedPayouts[0];

      // Ignorar si ya está en estado terminal
      if (
        payout.status === PayoutStatus.PAID ||
        payout.status === PayoutStatus.FAILED ||
        payout.status === PayoutStatus.CANCELED
      ) {
        this.logger.log(`Payout ${payoutId} ya se encuentra en estado terminal ${payout.status}. Ignorando.`);
        return;
      }

      // 2. Determinar si falla o se aprueba (Trigger determinístico: amount == 99.99)
      const isFailureTrigger = payout.amount.equals(new Prisma.Decimal('99.99'));

      if (isFailureTrigger) {
        // --- CASO FALLIDO: REVERSIÓN DE FONDOS ---
        const failureReason = 'SIMULATED_BANK_ACCOUNT_INVALID';

        // Lock en MerchantBalance
        const balances = await tx.$queryRaw<Array<{ id: string; availableBalance: Prisma.Decimal; pendingBalance: Prisma.Decimal }>>`
          SELECT id, "availableBalance", "pendingBalance"
          FROM "MerchantBalance"
          WHERE "merchantId" = ${payout.merchantId}
          FOR UPDATE
        `;

        const currentBalance = balances[0];

        // Revertir débito: Devolver el dinero a availableBalance
        const restoredAvailable = currentBalance.availableBalance.plus(payout.amount);
        await tx.merchantBalance.update({
          where: { merchantId: payout.merchantId },
          data: {
            availableBalance: restoredAvailable,
            updatedAt: new Date(),
          },
        });

        // Actualizar Payout a FAILED
        const failedPayout = await tx.payout.update({
          where: { id: payout.id },
          data: {
            status: PayoutStatus.FAILED,
            failureReason,
            updatedAt: new Date(),
          },
        });

        // Crear BalanceTransaction de ajuste (type: ADJUSTMENT) por la reversión
        await tx.balanceTransaction.create({
          data: {
            merchantId: payout.merchantId,
            type: BalanceTransactionType.ADJUSTMENT,
            amount: payout.amount,
            fee: new Prisma.Decimal(0),
            net: payout.amount, // Crédito positivo de reversión
            currency: payout.currency,
            balanceAfter: restoredAvailable.plus(currentBalance.pendingBalance),
            payoutId: payout.id,
            description: `Reversal for failed payout ${payout.id} (${failureReason})`,
          },
        });

        const formattedResponse = this.formatPayoutResponse(failedPayout);

        // OutboxEvent + Webhook
        await tx.outboxEvent.create({
          data: {
            aggregateType: 'Payout',
            aggregateId: failedPayout.id,
            eventType: 'payout.failed',
            partitionKey: payout.merchantId,
            payload: formattedResponse,
            status: OutboxStatus.PENDING_PUBLISH,
          },
        });

        await this.webhookService.enqueueNotificationForMerchant(
          payout.merchantId,
          failedPayout.id,
          'payout.failed',
          formattedResponse,
          tx,
        );

        this.logger.warn(`[PAYOUT_FAILED] Payout ${payoutId} falló y sus fondos fueron revertidos al disponible.`);
      } else {
        // --- CASO EXITOSO: PAID ---
        const paidPayout = await tx.payout.update({
          where: { id: payout.id },
          data: {
            status: PayoutStatus.PAID,
            updatedAt: new Date(),
          },
        });

        const formattedResponse = this.formatPayoutResponse(paidPayout);

        await tx.outboxEvent.create({
          data: {
            aggregateType: 'Payout',
            aggregateId: paidPayout.id,
            eventType: 'payout.paid',
            partitionKey: payout.merchantId,
            payload: formattedResponse,
            status: OutboxStatus.PENDING_PUBLISH,
          },
        });

        await this.webhookService.enqueueNotificationForMerchant(
          payout.merchantId,
          paidPayout.id,
          'payout.paid',
          formattedResponse,
          tx,
        );

        this.logger.log(`[PAYOUT_PAID] Payout ${payoutId} completado exitosamente (PAID).`);
      }
    });
  }

  async getPayoutById(merchantId: string, id: string) {
    const payout = await this.prisma.payout.findFirst({
      where: { id, merchantId },
    });

    if (!payout) {
      throw new NotFoundException(`Payout con ID ${id} no encontrado para este merchant`);
    }

    return this.formatPayoutResponse(payout);
  }

  async listPayoutsByMerchant(merchantId: string) {
    const payouts = await this.prisma.payout.findMany({
      where: { merchantId },
      orderBy: { createdAt: 'desc' },
    });

    return payouts.map((p) => this.formatPayoutResponse(p));
  }

  private formatPayoutResponse(payout: Payout) {
    return {
      id: payout.id,
      object: 'payout',
      merchantId: payout.merchantId,
      amount: Number(payout.amount),
      currency: payout.currency,
      status: payout.status.toLowerCase(),
      destinationDescription: payout.destinationDescription,
      failureReason: payout.failureReason,
      createdAt: payout.createdAt,
      updatedAt: payout.updatedAt,
    };
  }
}
