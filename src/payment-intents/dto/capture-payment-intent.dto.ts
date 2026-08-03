import { IsOptional, IsNumber, Min } from 'class-validator';
import { Type } from 'class-transformer';

export class CapturePaymentIntentDto {
  /**
   * Monto opcional a capturar (para captura parcial, menor o igual al autorizado)
   */
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0.5, { message: 'El monto mínimo a capturar es 0.50' })
  amountToCapture?: number;
}
