import {
  IsNumber,
  IsString,
  IsOptional,
  IsUUID,
  IsEnum,
  IsBoolean,
  Min,
  Length,
  IsObject,
} from 'class-validator';
import { CaptureMethod } from '@prisma/client';
import { Type } from 'class-transformer';

export class CreatePaymentIntentDto {
  /**
   * Monto de la transacción en unidades principales (ej: 100.50)
   */
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0.5, { message: 'El monto mínimo es 0.50' })
  amount: number;

  /**
   * Moneda en formato ISO 4217 (ej: 'USD', 'MXN', 'EUR')
   */
  @IsString()
  @Length(3, 3, { message: 'Currency debe tener exactamente 3 caracteres (ej: USD)' })
  currency: string;

  @IsOptional()
  @IsUUID()
  customerId?: string;

  /**
   * Token opaco del Vault (tok_...) o ID del PaymentMethod guardado
   */
  @IsOptional()
  @IsString()
  paymentMethodToken?: string;

  @IsOptional()
  @IsEnum(CaptureMethod)
  captureMethod?: CaptureMethod;

  /**
   * Si es true y se provee un paymentMethodToken, dispara la confirmación inmediatamente
   */
  @IsOptional()
  @IsBoolean()
  confirm?: boolean;

  @IsOptional()
  @IsString()
  statementDescriptor?: string;

  @IsOptional()
  @IsObject()
  metadata?: Record<string, any>;
}
