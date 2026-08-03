import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../core/database/prisma.service';
import { CreateAccountDto } from './dto/create-account.dto';
import { UpdateBalanceDto, BalanceOperationType } from './dto/update-balance.dto';
import { InsufficientFundsException } from './exceptions/insufficient-funds.exception';
import { Account, Prisma } from '@prisma/client';

@Injectable()
export class AccountsService {
  constructor(private readonly prisma: PrismaService) {}

  async createAccount(dto: CreateAccountDto): Promise<Account> {
    const existing = await this.prisma.account.findFirst({
      where: {
        OR: [{ accountNumber: dto.accountNumber }, { iban: dto.iban }],
      },
    });

    if (existing) {
      throw new BadRequestException('Account with given Account Number or IBAN already exists');
    }

    return this.prisma.account.create({
      data: {
        accountNumber: dto.accountNumber,
        iban: dto.iban,
        bic: dto.bic,
        currency: dto.currency,
        balance: new Prisma.Decimal(dto.initialBalance),
        status: dto.status ?? 'ACTIVE',
      },
    });
  }

  async getAccountById(id: string): Promise<Account> {
    const account = await this.prisma.account.findUnique({
      where: { id },
    });

    if (!account) {
      throw new NotFoundException(`Account with ID ${id} not found`);
    }

    return account;
  }

  async getAccountByIban(iban: string): Promise<Account> {
    const account = await this.prisma.account.findUnique({
      where: { iban },
    });

    if (!account) {
      throw new NotFoundException(`Account with IBAN ${iban} not found`);
    }

    return account;
  }

  async findAll(): Promise<Account[]> {
    return this.prisma.account.findMany({
      orderBy: { createdAt: 'desc' },
    });
  }

  /**
   * Método Crítico de Concurrencia (Bloqueo Pesimista / Pessimistic Locking)
   * Ejecuta un SELECT ... FOR UPDATE explícito en PostgreSQL dentro de una
   * Transacción Interactiva ($transaction) de Prisma para prevenir race conditions.
   */
  async updateBalanceWithPessimisticLock(
    accountId: string,
    dto: UpdateBalanceDto,
  ): Promise<Account> {
    return this.prisma.$transaction(async (tx) => {
      // 1. FOR UPDATE: Bloquea la fila en PostgreSQL a nivel de transacción
      const lockedAccounts = await tx.$queryRaw<Account[]>`
        SELECT id, "accountNumber", iban, bic, currency, balance, "reservedBalance", status, "createdAt", "updatedAt"
        FROM "Account"
        WHERE id = ${accountId}
        FOR UPDATE
      `;

      if (!lockedAccounts || lockedAccounts.length === 0) {
        throw new NotFoundException(`Account with ID ${accountId} not found for locked update`);
      }

      const account = lockedAccounts[0];

      if (account.status !== 'ACTIVE') {
        throw new BadRequestException(`Account ${accountId} is not ACTIVE (current status: ${account.status})`);
      }

      const currentBalance = new Prisma.Decimal(account.balance);
      const amountDecimal = new Prisma.Decimal(dto.amount);

      let newBalance: Prisma.Decimal;

      if (dto.operation === BalanceOperationType.DEBIT) {
        if (currentBalance.lessThan(amountDecimal)) {
          throw new InsufficientFundsException(
            accountId,
            dto.amount,
            currentBalance.toNumber(),
          );
        }
        newBalance = currentBalance.minus(amountDecimal);
      } else {
        newBalance = currentBalance.plus(amountDecimal);
      }

      // 2. Modifica el saldo dentro de la misma transacción garantizada
      const updatedAccount = await tx.account.update({
        where: { id: accountId },
        data: {
          balance: newBalance,
        },
      });

      return updatedAccount;
    });
  }
}
