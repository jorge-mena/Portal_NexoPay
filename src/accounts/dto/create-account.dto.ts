import { IsString, IsNotEmpty, IsNumber, IsPositive, IsEnum, Matches } from 'class-validator';
import { AccountStatus } from '@prisma/client';

export class CreateAccountDto {
  @IsString()
  @IsNotEmpty()
  accountNumber: string;

  @IsString()
  @IsNotEmpty()
  @Matches(/^[A-Z]{2}[0-9]{2}[A-Z0-9]{1,30}$/, {
    message: 'iban must be a valid IBAN format (e.g. US33123456789012345678)',
  })
  iban: string;

  @IsString()
  @IsNotEmpty()
  @Matches(/^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/, {
    message: 'bic must be a valid SWIFT/BIC code (8 or 11 alphanumeric characters)',
  })
  bic: string;

  @IsString()
  @IsNotEmpty()
  @Matches(/^[A-Z]{3}$/, {
    message: 'currency must be a valid ISO 4217 code (e.g. USD, EUR)',
  })
  currency: string;

  @IsNumber({ maxDecimalPlaces: 4 })
  @IsPositive()
  initialBalance: number;

  @IsEnum(AccountStatus)
  status?: AccountStatus = AccountStatus.ACTIVE;
}
