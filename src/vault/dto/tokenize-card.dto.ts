import { IsString, Length, IsInt, Min, Max, Matches, IsUUID } from 'class-validator';

export class TokenizeCardDto {
  /**
   * Número de tarjeta (PAN). Se valida con Luhn en el servicio.
   * Solo dígitos, sin espacios ni guiones.
   */
  @IsString()
  @Matches(/^\d{13,19}$/, {
    message: 'El número de tarjeta debe contener entre 13 y 19 dígitos numéricos',
  })
  number: string;

  @IsInt()
  @Min(1)
  @Max(12)
  expMonth: number;

  @IsInt()
  @Min(2024)
  @Max(2099)
  expYear: number;

  /**
   * CVV/CVC. Solo se usa en memoria para validación.
   * NUNCA se persiste ni se logea.
   */
  @IsString()
  @Matches(/^\d{3,4}$/, {
    message: 'El CVV debe contener 3 o 4 dígitos numéricos',
  })
  cvv: string;

  @IsUUID()
  customerId: string;
}
