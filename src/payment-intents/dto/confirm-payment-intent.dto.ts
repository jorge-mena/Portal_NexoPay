import { IsOptional, IsString } from 'class-validator';

export class ConfirmPaymentIntentDto {
  /**
   * Token opaco del Vault (tok_...) si se adjunta al momento de confirmar
   */
  @IsOptional()
  @IsString()
  paymentMethodToken?: string;
}
