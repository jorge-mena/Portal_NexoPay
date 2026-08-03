import {
  Controller,
  Post,
  Body,
  HttpCode,
  HttpStatus,
  UseGuards,
} from '@nestjs/common';
import { VaultService } from './vault.service';
import { TokenizeCardDto } from './dto/tokenize-card.dto';
import { PublishableKeyAuthGuard } from '../core/auth/publishable-key-auth.guard';

@Controller('vault')
@UseGuards(PublishableKeyAuthGuard)
export class VaultController {
  constructor(private readonly vaultService: VaultService) {}

  /**
   * POST /vault/tokenize
   *
   * Recibe el payload crudo de una tarjeta desde el SDK/navegador del cliente final,
   * valida, tokeniza en el Vault y retorna la referencia opaca (tok_...).
   *
   * SEGURIDAD PCI-DSS:
   * Protegido por PublishableKeyAuthGuard (x-publishable-key: pk_live_...).
   * NUNCA requiere la secret key (sk_live_...), impidiendo la exposición de credenciales del servidor.
   */
  @Post('tokenize')
  @HttpCode(HttpStatus.CREATED)
  async tokenize(@Body() dto: TokenizeCardDto) {
    const paymentMethod = await this.vaultService.tokenizeCard(
      dto.customerId,
      dto.number,
      dto.expMonth,
      dto.expYear,
      dto.cvv,
    );

    return {
      id: paymentMethod.id,
      token: paymentMethod.token,
      last4: paymentMethod.last4,
      brand: paymentMethod.brand,
      expMonth: paymentMethod.expMonth,
      expYear: paymentMethod.expYear,
      isDefault: paymentMethod.isDefault,
      createdAt: paymentMethod.createdAt,
      // SEGURIDAD: La respuesta NUNCA incluye el PAN, CVV, ni el fingerprint
    };
  }
}
