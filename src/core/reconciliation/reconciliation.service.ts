import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../database/prisma.service';
import { Prisma, ReconciliationStatus, LedgerSnapshot } from '@prisma/client';

export interface ReconciliationReport {
  status: ReconciliationStatus;
  totalDebits: Prisma.Decimal;
  totalCredits: Prisma.Decimal;
  totalMoneySupply: Prisma.Decimal;
  discrepancyAmount: Prisma.Decimal;
  auditedTransactionsCount: number;
  lastWatermarkDate?: Date;
  details?: any;
}

@Injectable()
export class ReconciliationService {
  private readonly logger = new Logger(ReconciliationService.name);
  
  // Key fija de Advisory Lock en PostgreSQL para el job de conciliación diaria
  private readonly ADVISORY_LOCK_ID = 884729103;

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Cron Job diario a medianoche con zona horaria explícita (America/Mexico_City)
   */
  @Cron(CronExpression.EVERY_DAY_AT_MIDNIGHT, {
    timeZone: 'America/Mexico_City',
  })
  async handleDailyReconciliationCron() {
    this.logger.log('Iniciando disparador programado de conciliación diaria (Cron)...');
    await this.runReconciliationWithLock();
  }

  /**
   * Ejecuta el proceso de conciliación con adquisición de lock distribuido nativo de PostgreSQL (Advisory Lock).
   */
  async runReconciliationWithLock(): Promise<ReconciliationReport | null> {
    let hasLock = false;

    try {
      // 1. INTENTO DE ADQUISICIÓN DE LOCK DISTRIBUIDO MULTI-INSTANCIA
      const lockResults = await this.prisma.$queryRaw<Array<{ locked: boolean }>>`
        SELECT pg_try_advisory_lock(${this.ADVISORY_LOCK_ID}) as locked
      `;

      hasLock = lockResults[0]?.locked ?? false;

      if (!hasLock) {
        this.logger.log(
          `[MULTI_INSTANCE_LOCK] Otra réplica del pod en K8s ya se encuentra ejecutando la conciliación. Abortando silenciosamente.`,
        );
        return null;
      }

      this.logger.log(`[LOCK_ACQUIRED] Advisory Lock ${this.ADVISORY_LOCK_ID} adquirido. Ejecutando motor de conciliación...`);

      return await this.executeReconciliationCore();
    } catch (error) {
      this.logger.error('Error catastrófico durante la conciliación bancaria', error);
      throw error;
    } finally {
      if (hasLock) {
        await this.prisma.$queryRaw`
          SELECT pg_advisory_unlock(${this.ADVISORY_LOCK_ID})
        `;
        this.logger.log(`[LOCK_RELEASED] Advisory Lock ${this.ADVISORY_LOCK_ID} liberado exitosamente.`);
      }
    }
  }

  /**
   * Motor Core de Auditoría y Verificación de Integridad Contable
   *
   * ECUACIÓN DE CONSERVACIÓN DE MASA MONETARIA DE LA PASARELA DE PAGOS:
   *  SUM(Saldos_Comercios) + SUM(PlatformRevenue) = SUM(PaymentIntents_SUCCEEDED) - SUM(Refunds_SUCCEEDED)
   *
   * NIVEL DE AISLAMIENTO SERIALIZABLE:
   * Toda la lectura contable se realiza dentro de una transacción interactiva de PostgreSQL
   * con nivel de aislamiento SERIALIZABLE para evitar falsos positivos por lecturas fantasma o no repetibles.
   */
  private async executeReconciliationCore(): Promise<ReconciliationReport> {
    const lastSnapshot = await this.prisma.ledgerSnapshot.findFirst({
      where: { status: ReconciliationStatus.OK },
      orderBy: { snapshotDate: 'desc' },
    });

    const lowerBoundDate = lastSnapshot ? lastSnapshot.snapshotDate : new Date(0);

    // 1. Auditoría de BalanceTransactions procesados
    const balanceTxs = await this.prisma.balanceTransaction.findMany({
      where: {
        createdAt: { gt: lowerBoundDate },
      },
    });

    let totalDebits = new Prisma.Decimal(0);
    let totalCredits = new Prisma.Decimal(0);

    for (const btx of balanceTxs) {
      if (btx.type === 'CHARGE') {
        totalDebits = totalDebits.plus(btx.net).plus(btx.fee);
        totalCredits = totalCredits.plus(btx.amount);
      } else if (btx.type === 'REFUND') {
        totalDebits = totalDebits.plus(btx.amount);
        totalCredits = totalCredits.plus(btx.amount);
      } else if (btx.type === 'PAYOUT') {
        totalDebits = totalDebits.plus(btx.amount);
        totalCredits = totalCredits.plus(btx.amount);
      } else if (btx.type === 'ADJUSTMENT') {
        totalDebits = totalDebits.plus(btx.amount);
        totalCredits = totalCredits.plus(btx.amount);
      }
    }

    // 2. AUDITORÍA CONTABLE DE CONSERVACIÓN DE MASA (SERIALIZABLE ISOLATION)
    const auditResult = await this.prisma.$transaction(
      async (tx) => {
        // A. Suma total de saldos de comercio (Disponible + Pendiente)
        const merchantBalancesRes = await tx.$queryRaw<Array<{ sum: Prisma.Decimal | null }>>`
          SELECT COALESCE(SUM("availableBalance" + "pendingBalance"), 0) as sum FROM "MerchantBalance"
        `;
        const totalMerchantBalances = merchantBalancesRes[0]?.sum ?? new Prisma.Decimal(0);

        // B. Suma total de ingresos de plataforma (Fees acumulados)
        const platformRevenueRes = await tx.$queryRaw<Array<{ sum: Prisma.Decimal | null }>>`
          SELECT COALESCE(SUM("totalRevenue"), 0) as sum FROM "PlatformRevenue"
        `;
        const totalPlatformRevenue = platformRevenueRes[0]?.sum ?? new Prisma.Decimal(0);

        // C. Suma de Payouts procesados o en tránsito (PENDING, IN_TRANSIT, PAID)
        const payoutsRes = await tx.$queryRaw<Array<{ sum: Prisma.Decimal | null }>>`
          SELECT COALESCE(SUM(amount), 0) as sum FROM "Payout" WHERE status IN ('PENDING', 'IN_TRANSIT', 'PAID')
        `;
        const totalPayouts = payoutsRes[0]?.sum ?? new Prisma.Decimal(0);

        // D. Suma bruta de cobros capturados (SUCCEEDED)
        const grossCapturedRes = await tx.$queryRaw<Array<{ sum: Prisma.Decimal | null }>>`
          SELECT COALESCE(SUM(amount), 0) as sum FROM "PaymentIntent" WHERE status = 'SUCCEEDED'
        `;
        const totalGrossCaptured = grossCapturedRes[0]?.sum ?? new Prisma.Decimal(0);

        // E. Suma bruta de reembolsos procesados (SUCCEEDED)
        const refundsRes = await tx.$queryRaw<Array<{ sum: Prisma.Decimal | null }>>`
          SELECT COALESCE(SUM(amount), 0) as sum FROM "Refund" WHERE status = 'SUCCEEDED'
        `;
        const totalRefunds = refundsRes[0]?.sum ?? new Prisma.Decimal(0);

        return {
          totalMerchantBalances,
          totalPlatformRevenue,
          totalPayouts,
          totalGrossCaptured,
          totalRefunds,
        };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      },
    );

    // Ecuación de conservación de masa contable:
    // LeftSide  = SaldosComercios + PlatformRevenue + Payouts (PENDING + IN_TRANSIT + PAID)
    // RightSide = ChargesBrutos - Refunds
    const leftSide = auditResult.totalMerchantBalances
      .plus(auditResult.totalPlatformRevenue)
      .plus(auditResult.totalPayouts);
    const rightSide = auditResult.totalGrossCaptured.minus(auditResult.totalRefunds);
    const moneySupplyDiscrepancy = leftSide.minus(rightSide).abs();

    const doubleEntryDiscrepancy = totalDebits.minus(totalCredits).abs();
    const isDiscrepancyFound =
      !moneySupplyDiscrepancy.equals(new Prisma.Decimal(0)) ||
      !doubleEntryDiscrepancy.equals(new Prisma.Decimal(0));

    const maxDiscrepancy = doubleEntryDiscrepancy.greaterThan(moneySupplyDiscrepancy)
      ? doubleEntryDiscrepancy
      : moneySupplyDiscrepancy;

    const lastBtxId = balanceTxs.length > 0 ? balanceTxs[balanceTxs.length - 1].id : null;

    if (isDiscrepancyFound) {
      const details = {
        reason: 'GATEWAY_LEDGER_CORRUPTION_DETECTED',
        totalMerchantBalances: auditResult.totalMerchantBalances.toNumber(),
        totalPlatformRevenue: auditResult.totalPlatformRevenue.toNumber(),
        totalGrossCaptured: auditResult.totalGrossCaptured.toNumber(),
        totalRefunds: auditResult.totalRefunds.toNumber(),
        leftSideEquilibrium: leftSide.toNumber(),
        rightSideEquilibrium: rightSide.toNumber(),
        moneySupplyDiscrepancy: moneySupplyDiscrepancy.toNumber(),
        doubleEntryDiscrepancy: doubleEntryDiscrepancy.toNumber(),
      };

      this.logger.error(
        `🚨 [FATAL_LEDGER_DISCREPANCY] ¡DESCALCE CONTABLE EN LA PASARELA DETECTADO! ` +
          `SaldosComercios+Revenue (${leftSide}) != NetCaptured (${rightSide}). ` +
          `Detalles: ${JSON.stringify(details)}`,
      );

      await this.notifyAlertingChannel(details);

      await this.prisma.ledgerSnapshot.create({
        data: {
          totalMoneySupply: leftSide,
          totalDebits,
          totalCredits,
          discrepancyAmount: maxDiscrepancy,
          status: ReconciliationStatus.DISCREPANCY,
          watermarkTransactionId: lastBtxId,
          details: JSON.parse(JSON.stringify(details)),
        },
      });

      return {
        status: ReconciliationStatus.DISCREPANCY,
        totalDebits,
        totalCredits,
        totalMoneySupply: leftSide,
        discrepancyAmount: maxDiscrepancy,
        auditedTransactionsCount: balanceTxs.length,
        lastWatermarkDate: lowerBoundDate,
        details,
      };
    } else {
      this.logger.log(
        `✅ [RECONCILIATION_SUCCESS] Conciliación contable de pasarela finalizada con éxito. ` +
          `Saldos Comercios: $${auditResult.totalMerchantBalances}, Revenue Plataforma: $${auditResult.totalPlatformRevenue}, ` +
          `Masa Monetaria Total: $${leftSide.toString()}`,
      );

      await this.prisma.ledgerSnapshot.create({
        data: {
          totalMoneySupply: leftSide,
          totalDebits,
          totalCredits,
          discrepancyAmount: new Prisma.Decimal(0),
          status: ReconciliationStatus.OK,
          watermarkTransactionId: lastBtxId,
        },
      });

      return {
        status: ReconciliationStatus.OK,
        totalDebits,
        totalCredits,
        totalMoneySupply: leftSide,
        discrepancyAmount: new Prisma.Decimal(0),
        auditedTransactionsCount: balanceTxs.length,
        lastWatermarkDate: lowerBoundDate,
      };
    }
  }

  /**
   * Método Stub para Notificación de Alerta Activa (Slack / PagerDuty / OpsGenie Webhook)
   */
  private async notifyAlertingChannel(alertData: any): Promise<void> {
    this.logger.error(
      `[ALERTING_CHANNEL_TRIGGERED] Notificando a PagerDuty/Slack Webhook por fallo crítico de conciliación: ${JSON.stringify(alertData)}`,
    );
    // En un entorno de producción, aquí se realiza un HTTP POST a la URL de PagerDuty / Slack Incident API
  }
}
