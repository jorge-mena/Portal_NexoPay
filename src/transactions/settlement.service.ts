import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../core/database/prisma.service';
import { Iso20022Service, Pacs008JsonPayload } from '../iso20022/iso20022.service';
import { WebhookService } from '../core/webhooks/webhook.service';
import { MetricsService } from '../core/metrics/metrics.service';
import { Account, Transaction, TransactionStatus, OutboxStatus, Prisma } from '@prisma/client';

export interface SettlementResult {
  processed: boolean;
  status: 'SETTLED' | 'REJECTED' | 'ALREADY_PROCESSED';
  reason?: string;
  transactionId?: string;
}

interface WebhookEnqueuePayload {
  accountId: string;
  eventId: string;
  eventType: string;
  payload: any;
}

@Injectable()
export class SettlementService {
  private readonly logger = new Logger(SettlementService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly iso20022Service: Iso20022Service,
    private readonly webhookService: WebhookService,
    private readonly metricsService: MetricsService,
  ) {}

  /**
   * Motor de Liquidación Contable (Settlement Engine)
   * Ejecuta la transferencia de fondos con protección contra race conditions, rebalances de consumer group y deadlocks.
   */
  async executeSettlement(pacs008: Pacs008JsonPayload): Promise<SettlementResult> {
    const startTime = Date.now();
    const txInfo = pacs008.Document.FIToFICstmrCdtTrf.CdtTrfTxInf;
    const endToEndId = txInfo.PmtId.EndToEndId;
    const uetr = txInfo.PmtId.UETR;
    const amountNumber = txInfo.IntrBkSttlmAmt.Value;
    const currency = txInfo.IntrBkSttlmAmt.Ccy;
    const sourceAccountId = txInfo.Dbtr.AccountId;
    const destinationAccountId = txInfo.Cdtr.AccountId;

    const { result, webhookToEnqueue } = await this.prisma.$transaction(async (tx) => {
      // -----------------------------------------------------------------------------------------
      // PASO (a): Bloqueo Pesimista de la Fila de Transacción & Protección contra Consumer Group Rebalance
      // -----------------------------------------------------------------------------------------
      const lockedTransactions = await tx.$queryRaw<Transaction[]>`
        SELECT id, "transactionRef", "endToEndId", "sourceAccountId", "destinationAccountId", amount, currency, status, "msgType", "rawPayloadJson", "isoXmlPayload", "failureReason", "createdAt", "updatedAt"
        FROM "Transaction"
        WHERE "endToEndId" = ${endToEndId}
        FOR UPDATE
      `;

      if (!lockedTransactions || lockedTransactions.length === 0) {
        throw new NotFoundException(`Transaction with EndToEndId ${endToEndId} not found`);
      }

      const transaction = lockedTransactions[0];

      // Proteccion de idempotencia contra rebalance: Si ya fue liquidadada o rechazada, abortamos inmediatamente
      if (transaction.status === TransactionStatus.SETTLED || transaction.status === TransactionStatus.REJECTED) {
        this.logger.warn(
          `[REBALANCE_PROTECTION] Transacción ${transaction.id} ya se encuentra en estado ${transaction.status}. Abortando liquidación.`,
        );
        return {
          result: {
            processed: false,
            status: 'ALREADY_PROCESSED' as const,
            transactionId: transaction.id,
          },
          webhookToEnqueue: null,
        };
      }

      // -----------------------------------------------------------------------------------------
      // PASO (b): PREVENCIÓN DE DEADLOCKS - Ordenamiento Lexicográfico de Cuentas
      // -----------------------------------------------------------------------------------------
      const sortedAccountIds = [sourceAccountId, destinationAccountId].sort();
      const lockedAccountsMap = new Map<string, Account>();

      for (const accId of sortedAccountIds) {
        const lockedList = await tx.$queryRaw<Account[]>`
          SELECT id, "accountNumber", iban, bic, currency, balance, "reservedBalance", status, "createdAt", "updatedAt"
          FROM "Account"
          WHERE id = ${accId}
          FOR UPDATE
        `;

        if (!lockedList || lockedList.length === 0) {
          throw new NotFoundException(`Account ${accId} not found for settlement lock`);
        }

        lockedAccountsMap.set(accId, lockedList[0]);
      }

      const sourceAccount = lockedAccountsMap.get(sourceAccountId)!;
      const destinationAccount = lockedAccountsMap.get(destinationAccountId)!;

      // -----------------------------------------------------------------------------------------
      // PASO (c) & (d) & (e): Verificación de Saldos y Ejecución de Liquidación o Rechazo de Negocio
      // -----------------------------------------------------------------------------------------
      const currentSourceBalance = new Prisma.Decimal(sourceAccount.balance);
      const amountDecimal = new Prisma.Decimal(amountNumber);

      let isBusinessValid = true;
      let failureReason: string | undefined = undefined;

      if (sourceAccount.status !== 'ACTIVE') {
        isBusinessValid = false;
        failureReason = `Source account ${sourceAccountId} is not ACTIVE (status: ${sourceAccount.status})`;
      } else if (destinationAccount.status !== 'ACTIVE') {
        isBusinessValid = false;
        failureReason = `Destination account ${destinationAccountId} is not ACTIVE (status: ${destinationAccount.status})`;
      } else if (currentSourceBalance.lessThan(amountDecimal)) {
        isBusinessValid = false;
        failureReason = `Insufficient funds. Required: ${amountNumber}, Available: ${currentSourceBalance.toNumber()}`;
      }

      let webhookData: WebhookEnqueuePayload | null = null;

      if (isBusinessValid) {
        // LIQUIDACIÓN EXITOSA (SETTLED)
        const newSourceBalance = currentSourceBalance.minus(amountDecimal);
        const newDestBalance = new Prisma.Decimal(destinationAccount.balance).plus(amountDecimal);

        await tx.account.update({
          where: { id: sourceAccountId },
          data: { balance: newSourceBalance },
        });

        await tx.account.update({
          where: { id: destinationAccountId },
          data: { balance: newDestBalance },
        });

        await tx.transaction.update({
          where: { id: transaction.id },
          data: {
            status: TransactionStatus.SETTLED,
            updatedAt: new Date(),
          },
        });

        const camt054Json = this.iso20022Service.buildCamt054Json({
          msgId: `CAMT054-${transaction.transactionRef}`,
          accountId: destinationAccountId,
          amount: amountNumber,
          currency,
          indicator: 'CRDT',
          status: 'BOOK',
          endToEndId,
          uetr,
        });

        await tx.outboxEvent.create({
          data: {
            aggregateType: 'TRANSACTION',
            aggregateId: transaction.id,
            eventType: 'PAYMENT_COMPLETED',
            partitionKey: destinationAccountId,
            payload: JSON.parse(JSON.stringify(camt054Json)),
            status: OutboxStatus.PENDING_PUBLISH,
          },
        });

        webhookData = {
          accountId: destinationAccountId,
          eventId: uetr,
          eventType: 'PAYMENT_COMPLETED',
          payload: camt054Json,
        };

        this.logger.log(`[SETTLEMENT_SUCCESS] Transacción ${transaction.id} liquidada exitosamente. Monto: ${amountNumber} ${currency}`);

        return {
          result: {
            processed: true,
            status: 'SETTLED' as const,
            transactionId: transaction.id,
          },
          webhookToEnqueue: webhookData,
        };
      } else {
        // RECHAZO DE NEGOCIO CONTROLADO (REJECTED)
        await tx.transaction.update({
          where: { id: transaction.id },
          data: {
            status: TransactionStatus.REJECTED,
            failureReason,
            updatedAt: new Date(),
          },
        });

        const camt054Json = this.iso20022Service.buildCamt054Json({
          msgId: `CAMT054-RJCT-${transaction.transactionRef}`,
          accountId: sourceAccountId,
          amount: amountNumber,
          currency,
          indicator: 'DBIT',
          status: 'RJCT',
          endToEndId,
          uetr,
          reason: failureReason,
        });

        await tx.outboxEvent.create({
          data: {
            aggregateType: 'TRANSACTION',
            aggregateId: transaction.id,
            eventType: 'PAYMENT_REJECTED',
            partitionKey: sourceAccountId,
            payload: JSON.parse(JSON.stringify(camt054Json)),
            status: OutboxStatus.PENDING_PUBLISH,
          },
        });

        webhookData = {
          accountId: sourceAccountId,
          eventId: uetr,
          eventType: 'PAYMENT_REJECTED',
          payload: camt054Json,
        };

        this.logger.warn(`[SETTLEMENT_REJECTED] Transacción ${transaction.id} rechazada por regla de negocio: ${failureReason}`);

        return {
          result: {
            processed: true,
            status: 'REJECTED' as const,
            reason: failureReason,
            transactionId: transaction.id,
          },
          webhookToEnqueue: webhookData,
        };
      }
    });

    const durationInSeconds = (Date.now() - startTime) / 1000;

    if (result.status === 'SETTLED' || result.status === 'REJECTED') {
      // Registro de Métricas Prometheus
      this.metricsService.recordPayment(result.status);
      this.metricsService.observeSettlementDuration(result.status, durationInSeconds);
    }

    if (webhookToEnqueue) {
      const payloadToEnqueue = webhookToEnqueue as WebhookEnqueuePayload;
      await this.webhookService.enqueueNotification(
        payloadToEnqueue.accountId,
        payloadToEnqueue.eventId,
        payloadToEnqueue.eventType,
        payloadToEnqueue.payload,
      );
    }

    return result;
  }

  /**
   * Persiste el contador de reintentos en PostgreSQL ante fallos transitorios en el SettlementConsumer.
   * Sobrevive a reinicios del proceso Node.js y rebalances de consumidor entre réplicas en K8s.
   */
  async recordProcessingFailure(
    endToEndId: string,
    errorMessage: string,
    maxRetries = 5,
  ): Promise<{ isExceeded: boolean; retryCount: number }> {
    if (!endToEndId) {
      return { isExceeded: true, retryCount: maxRetries };
    }

    return this.prisma.$transaction(async (tx) => {
      const lockedTx = await tx.$queryRaw<Transaction[]>`
        SELECT id, "transactionRef", "endToEndId", status, "retryCount", "lastError"
        FROM "Transaction"
        WHERE "endToEndId" = ${endToEndId}
        FOR UPDATE
      `;

      if (!lockedTx || lockedTx.length === 0) {
        return { isExceeded: true, retryCount: maxRetries };
      }

      const txRecord = lockedTx[0];
      const newRetryCount = (txRecord.retryCount || 0) + 1;
      const isExceeded = newRetryCount >= maxRetries;
      const failureReason = isExceeded
        ? `INFRA_RETRIES_EXCEEDED: ${errorMessage}`
        : txRecord.failureReason;

      await tx.transaction.update({
        where: { id: txRecord.id },
        data: {
          retryCount: newRetryCount,
          lastError: errorMessage,
          status: isExceeded ? TransactionStatus.FAILED : txRecord.status,
          failureReason,
          updatedAt: new Date(),
        },
      });

      return { isExceeded, retryCount: newRetryCount };
    });
  }
}
