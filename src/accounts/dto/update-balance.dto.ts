import { IsNumber, IsPositive, IsEnum, IsString, IsNotEmpty } from 'class-validator';

export enum BalanceOperationType {
  DEBIT = 'DEBIT',
  CREDIT = 'CREDIT',
}

export class UpdateBalanceDto {
  @IsNumber({ maxDecimalPlaces: 4 })
  @IsPositive()
  amount: number;

  @IsEnum(BalanceOperationType)
  operation: BalanceOperationType;

  @IsString()
  @IsNotEmpty()
  reference: string;
}
