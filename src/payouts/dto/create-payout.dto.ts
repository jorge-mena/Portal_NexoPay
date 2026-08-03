import { IsOptional, IsNumber, Min, IsString } from 'class-validator';
import { Type } from 'class-transformer';

export class CreatePayoutDto {
  /**
   * Monto opcional a retirar (si se omite, retira todo el availableBalance)
   */
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0.5, { message: 'El monto mínimo de payout es 0.50' })
  amount?: number;

  /**
   * Descripción del destino simulado
   */
  @IsOptional()
  @IsString()
  destinationDescription?: string;
}
