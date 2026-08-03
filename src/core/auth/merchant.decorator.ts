import { createParamDecorator, ExecutionContext } from '@nestjs/common';

/**
 * Decorador @CurrentMerchant() — extrae el merchant autenticado del request.
 *
 * Uso:
 * ```typescript
 * @Get('profile')
 * getProfile(@CurrentMerchant() merchant: MerchantContext) {
 *   return merchant;
 * }
 * ```
 *
 * El merchant es inyectado por el ApiKeyAuthGuard en request.merchant.
 */
export interface MerchantContext {
  id: string;
  name: string;
  email: string;
  publishableKey: string;
}

export const CurrentMerchant = createParamDecorator(
  (data: unknown, ctx: ExecutionContext): MerchantContext => {
    const request = ctx.switchToHttp().getRequest();
    return request.merchant;
  },
);
