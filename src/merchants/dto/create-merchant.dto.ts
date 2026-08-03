import { IsString, IsEmail, MinLength, MaxLength, IsOptional } from 'class-validator';

export class CreateMerchantDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name: string;

  @IsEmail()
  email: string;

  @IsOptional()
  @IsString()
  @MinLength(8, { message: 'La contraseña del dashboard debe tener al menos 8 caracteres' })
  password?: string;
}

