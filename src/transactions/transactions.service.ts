import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../core/database/prisma.service';
import { AccountsService } from '../accounts/accounts.service';
import { Iso20022Service } from '../iso20022/iso20022.service';
import { IdempotencyService } from '../core/idempotency/idempotency.service';
import { CreateTransferDto } from './dto/create-transfer.dto';
import { Prisma, IsoMessageType, TransactionStatus, OutboxStatus } from '@prisma/client';
import { v4 as uuidv4 } from 'uuid';

@Injectable()
export class TransactionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accountsService: AccountsService,
    private readonly iso20022Service: Iso20022Service,
    private readonly idempotencyService: IdempotencyService,
  ) {}

  /**
   * Punto de entrada principal de Ingesta de Pagos.
   * Realiza la creación atómica de Transaction + OutboxEvent en PostgreSQL
   * sin descontar saldo en este punto (procesamiento asíncrono).
   */
  async initiateTransfer(dto: CreateTransferDto, idempotencyKey: string) {
    // 1. Verificación e inserción de la llave de idempotencia
    const idempotency = await this.idempotencyService.lockOrFetch(
      idempotencyKey,
      dto.sourceAccountId,
    );

    if (idempotency.isCached) {
      return idempotency.responseBody;
    }

    try {
      // 2. Validación de existencia y estado de las cuentas origen/destino
      if (dto.sourceAccountId === dto.destinationAccountId) {
        throw new BadRequestException('Source and Destination accounts cannot be the same');
      }

      const sourceAccount = await this.accountsService.getAccountById(dto.sourceAccountId);
      const destinationAccount = await this.accountsService.getAccountById(dto.destinationAccountId);

      if (sourceAccount.currency !== dto.currency) {
        throw new BadRequestException(`Transfer currency (${dto.currency}) does not match source account currency (${sourceAccount.currency})`);
      }

      const transactionRef = `TRX-${Date.now()}-${uuidv4().substring(0, 8).toUpperCase()}`;
      const uetr = uuidv4();

      // 3. Transformación al estándar financiero ISO 20022 pacs.008 en formato JSON
      const pacs008Json = this.iso20022Service.buildPacs008Json({
        msgId: transactionRef,
        endToEndId: dto.endToEndId,
        uetr,
        amount: dto.amount,
        currency: dto.currency,
        debtor: {
          id: sourceAccount.id,
          iban: sourceAccount.iban,
          bic: sourceAccount.bic,
        },
        creditor: {
          id: destinationAccount.id,
          iban: destinationAccount.iban,
          bic: destinationAccount.bic,
        },
      });

      const responsePayload = {
        transactionId: transactionRef,
        endToEndId: dto.endToEndId,
        uetr,
        status: TransactionStatus.PENDING,
        message: 'Payment initiation accepted for processing',
      };

      // 4. ATOMIC TRANSACTION (Prisma $transaction):
      // Registra Transaction (PENDING) + OutboxEvent (PENDING_PUBLISH) + Completa IdempotencyKey
      await this.prisma.$transaction(async (tx) => {
        // A. Crear registro de Transacción
        const transaction = await tx.transaction.create({
          data: {
            transactionRef,
            endToEndId: dto.endToEndId,
            sourceAccountId: sourceAccount.id,
            destinationAccountId: destinationAccount.id,
            amount: new Prisma.Decimal(dto.amount),
            currency: dto.currency,
            status: TransactionStatus.PENDING,
            msgType: IsoMessageType.PACS_008,
            rawPayloadJson: JSON.parse(JSON.stringify(dto)),
          },
        });

        // B. Crear registro en Transactional Outbox (OutboxEvent)
        await tx.outboxEvent.create({
          data: {
            aggregateType: 'TRANSACTION',
            aggregateId: transaction.id,
            eventType: 'PAYMENT_INITIATED',
            partitionKey: sourceAccount.id, // Partition Key para Kafka
            payload: JSON.parse(JSON.stringify(pacs008Json)),
            status: OutboxStatus.PENDING_PUBLISH,
          },
        });

        // C. Marcar llave de idempotencia como COMPLETED con la respuesta cacheada
        await this.idempotencyService.completeKey(
          idempotencyKey,
          202,
          responsePayload,
          tx,
        );
      });

      return responsePayload;
    } catch (error) {
      // Si falla antes del commit, marcamos la llave de idempotencia como FAILED
      await this.idempotencyService.failKey(idempotencyKey);
      throw error;
    }
  }

  async getTransactionById(id: string) {
    const transaction = await this.prisma.transaction.findUnique({
      where: { id },
      include: {
        sourceAccount: true,
        destinationAccount: true,
      },
    });

    if (!transaction) {
      throw new NotFoundException(`Transaction ${id} not found`);
    }

    return transaction;
  }
}
