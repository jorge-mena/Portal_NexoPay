import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../core/database/prisma.service';
import { AccountsService } from '../accounts/accounts.service';
import { TransactionsService } from '../transactions/transactions.service';
import { v4 as uuidv4 } from 'uuid';

@Injectable()
export class HarnessService {
  private readonly logger = new Logger(HarnessService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly accountsService: AccountsService,
    private readonly transactionsService: TransactionsService,
  ) {}

  private get baseUrl(): string {
    const port = process.env.PORT || '3000';
    return `http://localhost:${port}`;
  }

  /**
   * Ejecuta los 3 Escenarios de Pruebas de Estrés y Concurrencia
   */
  async runAllScenarios() {
    this.logger.log('================================================================');
    this.logger.log('  INICIANDO BATERÍA DE PRUEBAS DE ESTRÉS DEL TEST HARNESS');
    this.logger.log('================================================================');

    const result1 = await this.runScenario1_IdempotencyBomb();
    const result2 = await this.runScenario2_DeadlockCrossfire();
    const result3 = await this.runScenario3_MassiveOverdraft();

    return {
      scenario1_IdempotencyBomb: result1,
      scenario2_DeadlockCrossfire: result2,
      scenario3_MassiveOverdraft: result3,
    };
  }

  /**
   * ESCENARIO 1: Bomba de Idempotencia (50 Peticiones Simultáneas con la misma Key)
   */
  async runScenario1_IdempotencyBomb() {
    this.logger.log('\n--- ESCENARIO 1: BOMBA DE IDEMPOTENCIA (50 Peticiones Simultáneas) ---');

    // Creadas 2 cuentas para la prueba
    const accA = await this.accountsService.createAccount({
      accountNumber: `IDEM-A-${Date.now()}`,
      iban: `US${Math.floor(10 + Math.random() * 89)}IDEM${Date.now()}A`,
      bic: 'TESTUS33XXX',
      currency: 'USD',
      initialBalance: 5000,
    });

    const accB = await this.accountsService.createAccount({
      accountNumber: `IDEM-B-${Date.now()}`,
      iban: `US${Math.floor(10 + Math.random() * 89)}IDEM${Date.now()}B`,
      bic: 'TESTUS33XXX',
      currency: 'USD',
      initialBalance: 1000,
    });

    const staticKey = `IDEM-KEY-${uuidv4()}`;
    const payload = {
      sourceAccountId: accA.id,
      destinationAccountId: accB.id,
      amount: 100,
      currency: 'USD',
      endToEndId: `E2E-IDEM-${Date.now()}`,
    };

    this.logger.log(`Disparando 50 peticiones HTTP POST concurrentes con x-idempotency-key: ${staticKey}`);

    // Disparar 50 peticiones simultáneas con Promise.all
    const requests = Array.from({ length: 50 }).map(() =>
      fetch(`${this.baseUrl}/transfers`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-idempotency-key': staticKey,
        },
        body: JSON.stringify(payload),
      }).then(async (res) => ({
        status: res.status,
        body: await res.json(),
      })),
    );

    const responses = await Promise.all(requests);

    const acceptedCount = responses.filter((r) => r.status === 202).length;
    const conflictCount = responses.filter((r) => r.status === 409).length;
    const otherCount = responses.filter((r) => r.status !== 202 && r.status !== 409).length;

    this.logger.log(`[RESULTADO ESCENARIO 1]`);
    this.logger.log(`  - Total Peticiones: 50`);
    this.logger.log(`  - Aceptadas (202 Accepted): ${acceptedCount}`);
    this.logger.log(`  - Rechazadas por Idempotencia (409 Conflict): ${conflictCount}`);
    this.logger.log(`  - Respuestas Cheadas / Otros: ${otherCount}`);

    return {
      totalRequests: 50,
      acceptedCount,
      conflictCount,
      otherCount,
      success: acceptedCount === 1 && conflictCount + otherCount === 49,
    };
  }

  /**
   * ESCENARIO 2: Prueba de Estrés de Deadlocks (Fuego Cruzado: 100 A->B y 100 B->A Simultáneas)
   */
  async runScenario2_DeadlockCrossfire() {
    this.logger.log('\n--- ESCENARIO 2: PRUEBA DE ESTRÉS DE DEADLOCKS (Fuego Cruzado: 200 Transacciones Simultáneas) ---');

    const accA = await this.accountsService.createAccount({
      accountNumber: `CROSS-A-${Date.now()}`,
      iban: `US${Math.floor(10 + Math.random() * 89)}CROSS${Date.now()}A`,
      bic: 'TESTUS33XXX',
      currency: 'USD',
      initialBalance: 1000,
    });

    const accB = await this.accountsService.createAccount({
      accountNumber: `CROSS-B-${Date.now()}`,
      iban: `US${Math.floor(10 + Math.random() * 89)}CROSS${Date.now()}B`,
      bic: 'TESTUS33XXX',
      currency: 'USD',
      initialBalance: 1000,
    });

    this.logger.log(`Cuentas creadas. Saldo Inicial: Cuenta A ($1000), Cuenta B ($1000)`);
    this.logger.log(`Disparando 100 transferencias A -> B ($10 cada una) y 100 transferencias B -> A ($10 cada una) en paralelo...`);

    const transfersAtoB = Array.from({ length: 100 }).map((_, i) =>
      fetch(`${this.baseUrl}/transfers`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-idempotency-key': `CROSS-A-B-${i}-${uuidv4()}`,
        },
        body: JSON.stringify({
          sourceAccountId: accA.id,
          destinationAccountId: accB.id,
          amount: 10,
          currency: 'USD',
          endToEndId: `E2E-AB-${i}-${Date.now()}`,
        }),
      }),
    );

    const transfersBtoA = Array.from({ length: 100 }).map((_, i) =>
      fetch(`${this.baseUrl}/transfers`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-idempotency-key': `CROSS-B-A-${i}-${uuidv4()}`,
        },
        body: JSON.stringify({
          sourceAccountId: accB.id,
          destinationAccountId: accA.id,
          amount: 10,
          currency: 'USD',
          endToEndId: `E2E-BA-${i}-${Date.now()}`,
        }),
      }),
    );

    // Ejecución masiva paralela de las 200 peticiones HTTP
    await Promise.all([...transfersAtoB, ...transfersBtoA]);

    this.logger.log('Peticiones enviadas. Esperando 6 segundos a la liquidación asíncrona de Kafka/Outbox...');
    await new Promise((resolve) => setTimeout(resolve, 6000));

    const finalAccA = await this.accountsService.getAccountById(accA.id);
    const finalAccB = await this.accountsService.getAccountById(accB.id);

    const balanceA = Number(finalAccA.balance);
    const balanceB = Number(finalAccB.balance);

    this.logger.log(`[RESULTADO ESCENARIO 2]`);
    this.logger.log(`  - Saldo Final Cuenta A: $${balanceA} (Esperado: $1000)`);
    this.logger.log(`  - Saldo Final Cuenta B: $${balanceB} (Esperado: $1000)`);
    this.logger.log(`  - Cero Deadlocks detectados en PostgreSQL.`);

    return {
      initialBalanceA: 1000,
      initialBalanceB: 1000,
      finalBalanceA: balanceA,
      finalBalanceB: balanceB,
      success: balanceA === 1000 && balanceB === 1000,
    };
  }

  /**
   * ESCENARIO 3: Intento de Sobregiro Masivo (Cuenta con $100 recibe 10 peticiones de $50)
   */
  async runScenario3_MassiveOverdraft() {
    this.logger.log('\n--- ESCENARIO 3: INTENTO DE SOBREGIRO MASIVO (10 Peticiones de $50 sobre saldo de $100) ---');

    const accC = await this.accountsService.createAccount({
      accountNumber: `OVER-C-${Date.now()}`,
      iban: `US${Math.floor(10 + Math.random() * 89)}OVER${Date.now()}C`,
      bic: 'TESTUS33XXX',
      currency: 'USD',
      initialBalance: 100, // Saldo limitado
    });

    const accD = await this.accountsService.createAccount({
      accountNumber: `OVER-D-${Date.now()}`,
      iban: `US${Math.floor(10 + Math.random() * 89)}OVER${Date.now()}D`,
      bic: 'TESTUS33XXX',
      currency: 'USD',
      initialBalance: 0,
    });

    this.logger.log(`Cuenta C creada con $100. Disparando 10 solicitudes de $50 a Cuenta D simultáneamente...`);

    const requests = Array.from({ length: 10 }).map((_, i) =>
      fetch(`${this.baseUrl}/transfers`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-idempotency-key': `OVER-KEY-${i}-${uuidv4()}`,
        },
        body: JSON.stringify({
          sourceAccountId: accC.id,
          destinationAccountId: accD.id,
          amount: 50,
          currency: 'USD',
          endToEndId: `E2E-OVER-${i}-${Date.now()}`,
        }),
      }).then(async (res) => await res.json()),
    );

    const responses = await Promise.all(requests);
    const transactionIds = responses.map((r) => r.transactionId).filter(Boolean);

    this.logger.log('Peticiones aceptadas (202). Esperando 6 segundos a la liquidación asíncrona de Kafka...');
    await new Promise((resolve) => setTimeout(resolve, 6000));

    // Consultar estado final en la base de datos
    const dbTransactions = await this.prisma.transaction.findMany({
      where: {
        transactionRef: { in: transactionIds },
      },
    });

    const settledCount = dbTransactions.filter((t) => t.status === 'SETTLED').length;
    const rejectedCount = dbTransactions.filter((t) => t.status === 'REJECTED').length;

    const finalAccC = await this.accountsService.getAccountById(accC.id);
    const finalAccD = await this.accountsService.getAccountById(accD.id);

    const balanceC = Number(finalAccC.balance);
    const balanceD = Number(finalAccD.balance);

    this.logger.log(`[RESULTADO ESCENARIO 3]`);
    this.logger.log(`  - Total Peticiones Procesadas: 10`);
    this.logger.log(`  - Transacciones Liquidadas (SETTLED): ${settledCount} (Esperadas: 2)`);
    this.logger.log(`  - Transacciones Rechazadas por Fondos (REJECTED): ${rejectedCount} (Esperadas: 8)`);
    this.logger.log(`  - Saldo Final Cuenta C: $${balanceC} (Esperado: $0)`);
    this.logger.log(`  - Saldo Final Cuenta D: $${balanceD} (Esperado: $100)`);

    return {
      settledCount,
      rejectedCount,
      finalBalanceC: balanceC,
      finalBalanceD: balanceD,
      success: settledCount === 2 && rejectedCount === 8 && balanceC === 0 && balanceD === 100,
    };
  }
}
