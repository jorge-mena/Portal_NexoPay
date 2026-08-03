import {
  Injectable,
  Logger,
  BadRequestException,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { PrismaService } from '../core/database/prisma.service';
import { IdempotencyService } from '../core/idempotency/idempotency.service';
import { VaultService } from '../vault/vault.service';
import { WebhookService } from '../core/webhooks/webhook.service';
import { MetricsService } from '../core/metrics/metrics.service';
import {
  PaymentIntent,
  PaymentIntentStatus,
  CaptureMethod,
  OutboxStatus,
  BalanceTransactionType,
  Prisma,
} from '@prisma/client';
import { createHash, randomUUID, randomBytes } from 'crypto';
import { CreatePaymentIntentDto } from './dto/create-payment-intent.dto';

/**
 * TABLA DE TRANSICIONES DE ESTADO VÁLIDAS (MÁQUINA DE ESTADOS EXPLÍCITA)
 *
 * Un PaymentIntent no puede saltar arbitrariamente entre estados.
 * Transiciones válidas:
 * - REQUIRES_PAYMENT_METHOD -> REQUIRES_CONFIRMATION, CANCELED
 * - REQUIRES_CONFIRMATION     -> PROCESSING, REQUIRES_PAYMENT_METHOD, CANCELED
 * - PROCESSING                 -> REQUIRES_CAPTURE, SUCCEEDED, FAILED
 * - REQUIRES_CAPTURE           -> SUCCEEDED, CANCELED
 * - SUCCEEDED / FAILED / CANCELED -> Estados terminales (sin salidas)
 */
export const VALID_TRANSITIONS: Record<PaymentIntentStatus, PaymentIntentStatus[]> = {
  REQUIRES_PAYMENT_METHOD: [
    PaymentIntentStatus.REQUIRES_CONFIRMATION,
    PaymentIntentStatus.CANCELED,
  ],
  REQUIRES_CONFIRMATION: [
    PaymentIntentStatus.PROCESSING,
    PaymentIntentStatus.REQUIRES_PAYMENT_METHOD,
    PaymentIntentStatus.CANCELED,
  ],
  PROCESSING: [
    PaymentIntentStatus.REQUIRES_CAPTURE,
    PaymentIntentStatus.SUCCEEDED,
    PaymentIntentStatus.FAILED,
  ],
  REQUIRES_CAPTURE: [
    PaymentIntentStatus.SUCCEEDED,
    PaymentIntentStatus.CANCELED,
    PaymentIntentStatus.FAILED,
  ],
  SUCCEEDED: [],
  FAILED: [],
  CANCELED: [],
};

@Injectable()
export class PaymentIntentsService {
  private readonly logger = new Logger(PaymentIntentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotencyService: IdempotencyService,
    private readonly vaultService: VaultService,
    private readonly webhookService: WebhookService,
    private readonly metricsService: MetricsService,
  ) {}

  /**
   * Crea un nuevo PaymentIntent para el merchant autenticado.
   */
  async createPaymentIntent(
    merchantId: string,
    dto: CreatePaymentIntentDto,
    idempotencyKey?: string,
  ) {
    // Manejo de idempotencia si se provee la cabecera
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

    let paymentMethodId: string | null = null;
    let initialStatus: PaymentIntentStatus = PaymentIntentStatus.REQUIRES_PAYMENT_METHOD;

    // Si se envió un token de tarjeta (tok_...), resolvemos el PaymentMethod en la base de datos
    if (dto.paymentMethodToken) {
      const pm = await this.prisma.paymentMethod.findUnique({
        where: { token: dto.paymentMethodToken },
      });
      if (!pm) {
        if (idempotencyKey) await this.idempotencyService.failKey(idempotencyKey);
        throw new BadRequestException(
          `PaymentMethod token ${dto.paymentMethodToken} no encontrado`,
        );
      }
      paymentMethodId = pm.id;
      initialStatus = PaymentIntentStatus.REQUIRES_CONFIRMATION;
    }

    const amountDecimal = new Prisma.Decimal(dto.amount);
    const currency = dto.currency.toUpperCase();

    const paymentIntent = await this.prisma.paymentIntent.create({
      data: {
        merchantId,
        clientSecret: 'pi_secret_' + randomBytes(24).toString('hex'),
        customerId: dto.customerId || null,
        paymentMethodId,
        amount: amountDecimal,
        currency,
        status: initialStatus,
        captureMethod: dto.captureMethod || CaptureMethod.AUTOMATIC,
        statementDescriptor: dto.statementDescriptor || null,
        metadata: dto.metadata ? (dto.metadata as Prisma.InputJsonValue) : Prisma.DbNull,
      },
      include: {
        paymentMethod: true,
        customer: true,
      },
    });

    this.logger.log(
      `[PAYMENT_INTENT_CREATED] id=${paymentIntent.id}, merchantId=${merchantId}, status=${paymentIntent.status}`,
    );

    // Si se solicitó confirmación inmediata (confirm = true)
    if (dto.confirm) {
      const confirmed = await this.confirmPaymentIntent(
        merchantId,
        paymentIntent.id,
        idempotencyKey,
      );
      return {
        ...confirmed,
        client_secret: paymentIntent.clientSecret,
        clientSecret: paymentIntent.clientSecret,
      };
    }

    const response = this.formatPaymentIntentResponse(paymentIntent, true);

    if (idempotencyKey) {
      await this.idempotencyService.completeKey(idempotencyKey, 201, response);
    }

    return response;
  }

  /**
   * Confirma un PaymentIntent disparando el flujo de autorización asíncrono.
   *
   * GARANTÍAS PRESERVADAS:
   * - Transacción atómica en PostgreSQL: Bloqueo de fila `SELECT ... FOR UPDATE` + inserción en OutboxEvent + Idempotencia.
   * - Transición explícita a PROCESSING.
   */
  async confirmPaymentIntent(
    merchantId: string,
    paymentIntentId: string,
    idempotencyKey?: string,
    paymentMethodToken?: string,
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
      const updatedIntent = await this.prisma.$transaction(async (tx) => {
        // 1. Bloqueo de tupla pesimista FOR UPDATE en PostgreSQL
        const lockedIntents = await tx.$queryRaw<PaymentIntent[]>`
          SELECT id, "client_secret" AS "clientSecret", "merchantId", "customerId", "paymentMethodId", amount, currency, status, "captureMethod", "statementDescriptor", "failureReason", "cancellationReason", metadata, "createdAt", "updatedAt"
          FROM "PaymentIntent"
          WHERE id = ${paymentIntentId} AND "merchantId" = ${merchantId}
          FOR UPDATE
        `;

        if (!lockedIntents || lockedIntents.length === 0) {
          throw new NotFoundException(
            `PaymentIntent con ID ${paymentIntentId} no encontrado para este merchant`,
          );
        }

        const intent = lockedIntents[0];
        let currentPmId = intent.paymentMethodId;

        // Si se adjunta un token durante la confirmación
        if (paymentMethodToken) {
          const pm = await tx.paymentMethod.findUnique({
            where: { token: paymentMethodToken },
          });
          if (!pm) {
            throw new BadRequestException(
              `PaymentMethod token ${paymentMethodToken} no encontrado`,
            );
          }
          currentPmId = pm.id;
        }

        if (!currentPmId) {
          throw new BadRequestException(
            'Se requiere un PaymentMethod para confirmar el PaymentIntent',
          );
        }

        // Si el estado era REQUIRES_PAYMENT_METHOD y ahora tiene PM, transicionamos a REQUIRES_CONFIRMATION primero
        let currentStatus = intent.status;
        if (currentStatus === PaymentIntentStatus.REQUIRES_PAYMENT_METHOD) {
          this.validateStateTransition(
            currentStatus,
            PaymentIntentStatus.REQUIRES_CONFIRMATION,
          );
          currentStatus = PaymentIntentStatus.REQUIRES_CONFIRMATION;
        }

        // Validar transición de REQUIRES_CONFIRMATION -> PROCESSING
        this.validateStateTransition(
          currentStatus,
          PaymentIntentStatus.PROCESSING,
        );

        // 2. Transicionar a PROCESSING
        const updated = await tx.paymentIntent.update({
          where: { id: paymentIntentId },
          data: {
            paymentMethodId: currentPmId,
            status: PaymentIntentStatus.PROCESSING,
            updatedAt: new Date(),
          },
          include: {
            paymentMethod: true,
            customer: true,
          },
        });

        // 3. Crear el OutboxEvent dentro de la misma transacción de PostgreSQL
        await tx.outboxEvent.create({
          data: {
            aggregateType: 'PaymentIntent',
            aggregateId: updated.id,
            eventType: 'payment_intent.authorized_requested',
            partitionKey: merchantId, // Almacena merchantId para el partition key de Kafka
            payload: {
              paymentIntentId: updated.id,
              merchantId,
              paymentMethodId: updated.paymentMethodId,
              amount: updated.amount.toString(),
              currency: updated.currency,
              captureMethod: updated.captureMethod,
            },
            status: OutboxStatus.PENDING_PUBLISH,
          },
        });

        return updated;
      });

      const response = this.formatPaymentIntentResponse(updatedIntent, false);

      if (idempotencyKey) {
        await this.idempotencyService.completeKey(idempotencyKey, 202, response);
      }

      this.logger.log(
        `[PAYMENT_INTENT_CONFIRMED] id=${updatedIntent.id}, status=PROCESSING, Outbox encolado`,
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
   * Captura manualmente un PaymentIntent en estado REQUIRES_CAPTURE.
   * Soporta captura parcial (amountToCapture <= intent.amount).
   *
   * Transacción atómica de PostgreSQL:
   * 1. FOR UPDATE lock en PaymentIntent
   * 2. Valida estado REQUIRES_CAPTURE
   * 3. Transiciona a SUCCEEDED (actualiza monto si es captura parcial)
   * 4. Inserta OutboxEvent (payment_intent.succeeded)
   * 5. Encola Webhook para merchant atómicamente
   */
  async capturePaymentIntent(
    merchantId: string,
    paymentIntentId: string,
    amountToCapture?: number,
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
      const capturedIntent = await this.prisma.$transaction(async (tx) => {
        const lockedIntents = await tx.$queryRaw<PaymentIntent[]>`
          SELECT id, "client_secret" AS "clientSecret", "merchantId", "customerId", "paymentMethodId", amount, currency, status, "captureMethod", "statementDescriptor", "failureReason", "cancellationReason", "retryCount", "lastError", metadata, "createdAt", "updatedAt"
          FROM "PaymentIntent"
          WHERE id = ${paymentIntentId} AND "merchantId" = ${merchantId}
          FOR UPDATE
        `;

        if (!lockedIntents || lockedIntents.length === 0) {
          throw new NotFoundException(
            `PaymentIntent con ID ${paymentIntentId} no encontrado para este merchant`,
          );
        }

        const intent = lockedIntents[0];

        if (intent.status !== PaymentIntentStatus.REQUIRES_CAPTURE) {
          throw new BadRequestException(
            `No es posible capturar un PaymentIntent en estado '${intent.status}'. Se requiere estado 'REQUIRES_CAPTURE'.`,
          );
        }

        let captureDecimal = intent.amount;
        if (amountToCapture !== undefined && amountToCapture !== null) {
          const requestedDecimal = new Prisma.Decimal(amountToCapture);
          if (requestedDecimal.lessThan(new Prisma.Decimal(0.5))) {
            throw new BadRequestException('El monto a capturar debe ser al menos 0.50');
          }
          if (requestedDecimal.greaterThan(intent.amount)) {
            throw new BadRequestException(
              `El monto a capturar (${amountToCapture}) excede el monto autorizado (${intent.amount})`,
            );
          }
          captureDecimal = requestedDecimal;
        }

        this.validateStateTransition(intent.status, PaymentIntentStatus.SUCCEEDED);

        const updated = await tx.paymentIntent.update({
          where: { id: intent.id },
          data: {
            amount: captureDecimal,
            status: PaymentIntentStatus.SUCCEEDED,
            updatedAt: new Date(),
          },
          include: {
            paymentMethod: true,
            customer: true,
          },
        });

        // Acreditar saldo neto al comercio y retener comisiones atómicamente
        await this.applyChargeToMerchantBalance(
          tx,
          merchantId,
          updated.id,
          updated.amount,
          updated.currency,
        );

        // Inserción en OutboxEvent dentro de la misma transacción
        await tx.outboxEvent.create({
          data: {
            aggregateType: 'PaymentIntent',
            aggregateId: updated.id,
            eventType: 'payment_intent.succeeded',
            partitionKey: merchantId,
            payload: this.formatPaymentIntentResponse(updated),
            status: OutboxStatus.PENDING_PUBLISH,
          },
        });

        // Encolar Webhook atómicamente dentro de la transacción
        await this.webhookService.enqueueNotificationForMerchant(
          merchantId,
          updated.id,
          'payment_intent.succeeded',
          this.formatPaymentIntentResponse(updated),
          tx,
        );

        return updated;
      });

      const response = this.formatPaymentIntentResponse(capturedIntent);

      if (idempotencyKey) {
        await this.idempotencyService.completeKey(idempotencyKey, 200, response);
      }

      this.logger.log(
        `[PAYMENT_INTENT_CAPTURED] id=${capturedIntent.id}, amount=${capturedIntent.amount}, status=SUCCEEDED`,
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
   * Consulta un PaymentIntent por ID verificando propiedad del merchant.
   * 
   * ⚠️ GARANTÍA DE AISLAMIENTO:
   * Excluye sistemáticamente `client_secret` (includeClientSecret = false).
   * El secreto sólo se entregó una única vez al servidor del comercio en la respuesta de POST /payment_intents.
   */
  async getPaymentIntentById(merchantId: string, id: string) {
    const intent = await this.prisma.paymentIntent.findFirst({
      where: { id, merchantId },
      include: {
        paymentMethod: true,
        customer: true,
      },
    });

    if (!intent) {
      throw new NotFoundException(
        `PaymentIntent con ID ${id} no encontrado para este merchant`,
      );
    }

    return this.formatPaymentIntentResponse(intent, false);
  }

  /**
   * Consulta paginada de PaymentIntents para el merchant autenticado.
   * 
   * ⚠️ DECISIÓN DE SEGURIDAD CONTRA FUGA DE CREDENCIALES TRANSIORIAS:
   * El client_secret NUNCA se incluye en la respuesta del listado general (includeClientSecret = false).
   * Dicho secreto es una credencial efímera de un solo uso para autorizar el cobro en el navegador web.
   * Exponerlo en el listado masivo permitiría a cualquier operador del panel o usuario con permiso genérico de lectura
   * usurpar sesiones de pago activas en curso.
   */
  async listPaymentIntents(
    merchantId: string,
    limit = 20,
    offset = 0,
    status?: PaymentIntentStatus,
  ) {
    const take = Math.min(Math.max(limit, 1), 100);
    const skip = Math.max(offset, 0);

    const where: Prisma.PaymentIntentWhereInput = {
      merchantId,
      ...(status ? { status } : {}),
    };

    const [intents, total] = await Promise.all([
      this.prisma.paymentIntent.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take,
        skip,
        include: {
          paymentMethod: true,
          customer: true,
        },
      }),
      this.prisma.paymentIntent.count({ where }),
    ]);

    const formattedData = intents.map((intent) =>
      this.formatPaymentIntentResponse(intent, false),
    );

    return {
      data: formattedData,
      total,
      limit: take,
      offset: skip,
      hasMore: skip + take < total,
    };
  }

  /**
   * Procesamiento asíncrono ejecutado por el Kafka Consumer (`PaymentProcessingConsumer`).
   *
   * PROTECCIÓN CONTRA REBALANCES:
   * Abre una transacción pesimista `SELECT ... FOR UPDATE` sobre la fila `"PaymentIntent"`.
   * Si la transacción ya fue procesada (`status !== 'PROCESSING'`), aborta de inmediato.
   */
  async processAuthorizationFromConsumer(
    paymentIntentId: string,
    merchantId: string,
  ) {
    const startTime = Date.now();

    return this.prisma.$transaction(async (tx) => {
      // 1. Bloqueo de tupla pesimista FOR UPDATE
      const lockedIntents = await tx.$queryRaw<PaymentIntent[]>`
        SELECT id, "client_secret" AS "clientSecret", "merchantId", "customerId", "paymentMethodId", amount, currency, status, "captureMethod", "statementDescriptor", "failureReason", "cancellationReason", metadata, "createdAt", "updatedAt"
        FROM "PaymentIntent"
        WHERE id = ${paymentIntentId}
        FOR UPDATE
      `;

      if (!lockedIntents || lockedIntents.length === 0) {
        throw new NotFoundException(`PaymentIntent ${paymentIntentId} no encontrado`);
      }

      const intent = lockedIntents[0];

      // Proteccion contra rebalances: Si ya no está en PROCESSING, abortar
      if (intent.status !== PaymentIntentStatus.PROCESSING) {
        this.logger.warn(
          `[REBALANCE_PROTECTION] PaymentIntent ${intent.id} está en estado ${intent.status}. Abortando procesamiento duplicate.`,
        );
        return { processed: false, status: intent.status };
      }

      // 2. Recuperar el PaymentMethod asociado para evaluar reglas de tarjetas de prueba
      const pm = await tx.paymentMethod.findUnique({
        where: { id: intent.paymentMethodId! },
      });

      if (!pm) {
        throw new BadRequestException(`PaymentMethod no encontrado para PaymentIntent ${intent.id}`);
      }

      // 3. Evaluar tarjetas de prueba determinísticas del Vault
      const testRejection = this.vaultService.getTestCardRejection(pm.last4);

      let targetStatus: PaymentIntentStatus;
      let failureReason: string | null = null;

      if (testRejection) {
        // Rechazo por tarjeta de prueba
        targetStatus = PaymentIntentStatus.FAILED;
        failureReason = testRejection;
      } else {
        // Aprobado
        targetStatus =
          intent.captureMethod === CaptureMethod.MANUAL
            ? PaymentIntentStatus.REQUIRES_CAPTURE
            : PaymentIntentStatus.SUCCEEDED;
      }

      // Validar transición explícita
      this.validateStateTransition(intent.status, targetStatus);

      // 4. Actualizar el estado del PaymentIntent
      const finalIntent = await tx.paymentIntent.update({
        where: { id: intent.id },
        data: {
          status: targetStatus,
          failureReason,
          updatedAt: new Date(),
        },
      });

      // Si el cobro se capturó automáticamente (SUCCEEDED), acreditar balance del comercio y retenes de comisiones
      if (targetStatus === PaymentIntentStatus.SUCCEEDED) {
        await this.applyChargeToMerchantBalance(
          tx,
          merchantId,
          finalIntent.id,
          finalIntent.amount,
          finalIntent.currency,
        );
      }

      // 5. Encolar notificación Webhook si llegó a SUCCEEDED o FAILED (dentro de tx atómico)
      if (targetStatus === PaymentIntentStatus.SUCCEEDED || targetStatus === PaymentIntentStatus.FAILED) {
        const eventType =
          targetStatus === PaymentIntentStatus.SUCCEEDED
            ? 'payment_intent.succeeded'
            : 'payment_intent.payment_failed';

        await this.webhookService.enqueueNotificationForMerchant(
          merchantId,
          finalIntent.id,
          eventType,
          this.formatPaymentIntentResponse(finalIntent),
          tx, // ATOMICIDAD: Transacción PostgreSQL garantizada
        );
      }

      // 6. Registrar métricas de Prometheus
      const durationSeconds = (Date.now() - startTime) / 1000;
      const metricStatus = targetStatus === PaymentIntentStatus.SUCCEEDED ? 'SETTLED' : 'REJECTED';
      this.metricsService.recordPayment(metricStatus);
      this.metricsService.observeSettlementDuration(metricStatus, durationSeconds);

      this.logger.log(
        `[PAYMENT_INTENT_SETTLED] id=${finalIntent.id}, status=${targetStatus}, duration=${durationSeconds}s`,
      );

      return { processed: true, status: targetStatus, intent: finalIntent };
    });
  }

  /**
   * Procesa la acreditación de saldo al comercio y la comisión de plataforma al capturar un cobro.
   *
   * REGLAS DE NEGOCIO:
   * - Tarifa estándar Stripe: 2.9% + $0.30 por cobro exitoso
   * - net = amount - fee
   * - Lock pesimista FOR UPDATE en MerchantBalance (ordenamiento consistente para evitar deadlocks)
   * - Actualiza pendingBalance / availableBalance
   * - Crea registro inmutable BalanceTransaction (type: CHARGE)
   * - Suma fee al total acumulado en PlatformRevenue
   */
  private async applyChargeToMerchantBalance(
    tx: Prisma.TransactionClient,
    merchantId: string,
    intentId: string,
    amount: Prisma.Decimal,
    currency: string,
  ) {
    // 1. Garantizar que exista MerchantBalance para este merchant
    await tx.$executeRaw`
      INSERT INTO "MerchantBalance" (id, "merchantId", "availableBalance", "pendingBalance", currency, "createdAt", "updatedAt")
      VALUES (${randomUUID()}, ${merchantId}, 0, 0, ${currency}, NOW(), NOW())
      ON CONFLICT ("merchantId") DO NOTHING
    `;

    // 2. Lock pesimista FOR UPDATE sobre la fila del MerchantBalance
    const balances = await tx.$queryRaw<Array<{ id: string; availableBalance: Prisma.Decimal; pendingBalance: Prisma.Decimal }>>`
      SELECT id, "availableBalance", "pendingBalance"
      FROM "MerchantBalance"
      WHERE "merchantId" = ${merchantId}
      FOR UPDATE
    `;

    if (!balances || balances.length === 0) {
      throw new NotFoundException(
        `Imposible obtener o inicializar el balance para el merchant ${merchantId} durante el cobro.`,
      );
    }

    const currentBalance = balances[0];

    // 3. Cálculo de la comisión Stripe-like en Decimal puro (sin pasar por float/Number):
    // 2.9% + $0.30 con redondeo a 4 decimales ROUND_HALF_UP
    const feeDecimal = amount
      .times(new Prisma.Decimal('0.029'))
      .plus(new Prisma.Decimal('0.30'))
      .toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);

    const netDecimal = amount.minus(feeDecimal);

    // 4. Acreditar net al pendingBalance
    const newPending = currentBalance.pendingBalance.plus(netDecimal);

    await tx.merchantBalance.update({
      where: { merchantId },
      data: {
        pendingBalance: newPending,
        updatedAt: new Date(),
      },
    });

    // 5. Crear registro de transacción de balance
    await tx.balanceTransaction.create({
      data: {
        merchantId,
        type: BalanceTransactionType.CHARGE,
        amount,
        fee: feeDecimal,
        net: netDecimal,
        currency,
        balanceAfter: newPending.plus(currentBalance.availableBalance),
        paymentIntentId: intentId,
        description: `Charge for PaymentIntent ${intentId}`,
      },
    });

    // 6. Incrementar ingresos de plataforma (PlatformRevenue)
    await tx.$executeRaw`
      INSERT INTO "PlatformRevenue" (id, "totalRevenue", currency, "createdAt", "updatedAt")
      VALUES ('singleton', ${feeDecimal}, ${currency}, NOW(), NOW())
      ON CONFLICT (id) DO UPDATE
      SET "totalRevenue" = "PlatformRevenue"."totalRevenue" + ${feeDecimal},
          "updatedAt" = NOW()
    `;
  }

  /**
   * Registra un fallo transitorio de procesamiento persistiendo el contador de reintentos en PostgreSQL.
   *
   * Sobrevive a reinicios del proceso Node.js y rebalances de consumidor entre réplicas K8s.
   * Si retryCount >= MAX_RETRIES (5), actualiza el estado a FAILED y encola el Webhook atómicamente.
   */
  async recordProcessingFailure(
    paymentIntentId: string,
    errorMessage: string,
    maxRetries = 5,
  ): Promise<{ isExceeded: boolean; retryCount: number }> {
    return this.prisma.$transaction(async (tx) => {
      const lockedIntents = await tx.$queryRaw<PaymentIntent[]>`
        SELECT id, "client_secret" AS "clientSecret", "merchantId", "customerId", "paymentMethodId", amount, currency, status, "captureMethod", "statementDescriptor", "failureReason", "cancellationReason", "retryCount", "lastError", metadata, "createdAt", "updatedAt"
        FROM "PaymentIntent"
        WHERE id = ${paymentIntentId}
        FOR UPDATE
      `;

      if (!lockedIntents || lockedIntents.length === 0) {
        return { isExceeded: false, retryCount: 0 };
      }

      const intent = lockedIntents[0];
      const newRetryCount = intent.retryCount + 1;
      const isExceeded = newRetryCount >= maxRetries;
      const failureReason = isExceeded
        ? `INFRA_RETRIES_EXCEEDED: ${errorMessage}`
        : intent.failureReason;

      const updatedIntent = await tx.paymentIntent.update({
        where: { id: intent.id },
        data: {
          retryCount: newRetryCount,
          lastError: errorMessage,
          status: isExceeded ? PaymentIntentStatus.FAILED : intent.status,
          failureReason,
          updatedAt: new Date(),
        },
      });

      if (isExceeded) {
        await this.webhookService.enqueueNotificationForMerchant(
          intent.merchantId,
          intent.id,
          'payment_intent.payment_failed',
          this.formatPaymentIntentResponse(updatedIntent),
          tx, // ATOMICIDAD: Transacción PostgreSQL garantizada
        );
      }

      return { isExceeded, retryCount: newRetryCount };
    });
  }

  /**
   * Valida una transición de estado contra la matriz explícita.
   */
  private validateStateTransition(
    currentStatus: PaymentIntentStatus,
    targetStatus: PaymentIntentStatus,
  ): void {
    const allowed = VALID_TRANSITIONS[currentStatus] || [];
    if (!allowed.includes(targetStatus)) {
      throw new BadRequestException(
        `Transición invalida de estado: No es posible cambiar de '${currentStatus}' a '${targetStatus}'. Transiciones permitidas: [${allowed.join(', ')}]`,
      );
    }
  }

  /**
   * Formatea la respuesta pública del PaymentIntent (estilo Stripe API).
   */
  private formatPaymentIntentResponse(
    intent: PaymentIntent & { paymentMethod?: any; customer?: any },
    includeClientSecret = false,
  ) {
    return {
      id: intent.id,
      object: 'payment_intent',
      ...(includeClientSecret && intent.clientSecret
        ? { client_secret: intent.clientSecret, clientSecret: intent.clientSecret }
        : {}),
      amount: Number(intent.amount),
      currency: intent.currency,
      status: intent.status.toLowerCase(),
      captureMethod: intent.captureMethod.toLowerCase(),
      customerId: intent.customerId,
      paymentMethodId: intent.paymentMethodId,
      paymentMethod: intent.paymentMethod
        ? {
            id: intent.paymentMethod.id,
            token: intent.paymentMethod.token,
            brand: intent.paymentMethod.brand,
            last4: intent.paymentMethod.last4,
            expMonth: intent.paymentMethod.expMonth,
            expYear: intent.paymentMethod.expYear,
          }
        : null,
      statementDescriptor: intent.statementDescriptor,
      failureReason: intent.failureReason,
      cancellationReason: intent.cancellationReason,
      metadata: intent.metadata,
      createdAt: intent.createdAt,
      updatedAt: intent.updatedAt,
    };
  }
}
