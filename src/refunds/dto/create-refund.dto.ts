import { IsUUID, IsOptional, IsNumber, Min, IsString, IsObject } from 'class-validator';
import { Type } from 'class-transformer';

export class CreateRefundDto {
  /**
   * ID del PaymentIntent a reembolsar
   */
  @IsUUID()
  paymentIntentId: string;

  /**
   * Monto opcional a reembolsar (si se omite, reembolso total del saldo disponible)
   */
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0.5, { message: 'El monto mínimo a reembolsar es 0.50' })
  amount?: number;

  @IsOptional()
  @IsString()
  reason?: string;

  @IsOptional()
  @IsObject()
  metadata?: Record<string, any>;
}
