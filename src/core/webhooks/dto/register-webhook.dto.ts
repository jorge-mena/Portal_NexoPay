import { IsString, IsNotEmpty, IsUrl, IsUUID } from 'class-validator';

export class RegisterWebhookDto {
  @IsUUID()
  @IsNotEmpty()
  accountId: string;

  @IsUrl({ require_tld: false }, { message: 'url must be a valid URL string' })
  @IsNotEmpty()
  url: string;

  @IsString()
  @IsNotEmpty()
  secret: string;
}
