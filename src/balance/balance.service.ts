import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../core/database/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class BalanceService {
  private readonly logger = new Logger(BalanceService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Consulta el balance (disponible y pendiente) del merchant autenticado.
   */
  async getMerchantBalance(merchantId: string) {
    let balance = await this.prisma.merchantBalance.findUnique({
      where: { merchantId },
    });

    if (!balance) {
      // Si no existe, creamos la fila inicial en cero
      balance = await this.prisma.merchantBalance.create({
        data: {
          merchantId,
          availableBalance: 0,
          pendingBalance: 0,
          currency: 'USD',
        },
      });
    }

    return {
      object: 'balance',
      merchantId: balance.merchantId,
      availableBalance: Number(balance.availableBalance),
      pendingBalance: Number(balance.pendingBalance),
      currency: balance.currency,
      updatedAt: balance.updatedAt,
    };
  }

  /**
   * Consulta el historial paginado de movimientos de balance (BalanceTransaction) del merchant.
   */
  async getBalanceTransactions(
    merchantId: string,
    limit = 20,
    offset = 0,
    type?: string,
  ) {
    const take = Math.min(Math.max(limit, 1), 100);
    const skip = Math.max(offset, 0);

    const where: Prisma.BalanceTransactionWhereInput = {
      merchantId,
      ...(type ? { type: type.toUpperCase() as any } : {}),
    };

    const [transactions, total] = await Promise.all([
      this.prisma.balanceTransaction.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take,
        skip,
        include: {
          paymentIntent: {
            select: { id: true, status: true, amount: true },
          },
          refund: {
            select: { id: true, status: true, amount: true },
          },
          payout: {
            select: { id: true, status: true, amount: true },
          },
        },
      }),
      this.prisma.balanceTransaction.count({ where }),
    ]);

    const formattedData = transactions.map((bt) => ({
      id: bt.id,
      object: 'balance_transaction',
      type: bt.type.toLowerCase(),
      amount: Number(bt.amount),
      fee: Number(bt.fee),
      net: Number(bt.net),
      currency: bt.currency,
      balanceAfter: Number(bt.balanceAfter),
      paymentIntentId: bt.paymentIntentId,
      refundId: bt.refundId,
      payoutId: bt.payoutId,
      description: bt.description,
      createdAt: bt.createdAt,
    }));

    return {
      data: formattedData,
      total,
      limit: take,
      offset: skip,
      hasMore: skip + take < total,
    };
  }
}
