import { BadRequestException } from '@nestjs/common';

export class InsufficientFundsException extends BadRequestException {
  constructor(accountId: string, requestedAmount: number, availableBalance: number) {
    super({
      statusCode: 400,
      error: 'INSUFFICIENT_FUNDS',
      message: `Account ${accountId} does not have sufficient funds for requested amount ${requestedAmount}. Available balance: ${availableBalance}`,
    });
  }
}
