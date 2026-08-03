import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';

@Injectable()
export class PublishableKeyAuthGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();

    // 1. Extraer la Publishable Key de la cabecera x-publishable-key o Authorization: Bearer pk_...
    const authHeader = request.headers['authorization'];
    const customHeader = request.headers['x-publishable-key'];

    let key: string | undefined;

    if (customHeader && typeof customHeader === 'string') {
      key = customHeader.trim();
    } else if (authHeader && typeof authHeader === 'string') {
      const parts = authHeader.split(' ');
      if (parts.length === 2 && (parts[0] === 'Bearer' || parts[0] === 'pk')) {
        key = parts[1].trim();
      }
    }

    if (!key || !key.startsWith('pk_live_')) {
      throw new UnauthorizedException(
        'Se requiere una Publishable Key válida (pk_live_...) para tokenización cliente-servidor.',
      );
    }

    // 2. Buscar al merchant en la base de datos por su publishableKey pública
    const merchant = await this.prisma.merchant.findUnique({
      where: { publishableKey: key },
      select: {
        id: true,
        name: true,
        email: true,
        publishableKey: true,
        isActive: true,
      },
    });

    if (!merchant || !merchant.isActive) {
      throw new UnauthorizedException(
        'Publishable Key no válida o merchant inactivo.',
      );
    }

    // 3. Inyectar el contexto autenticado del merchant en la solicitud
    request.merchant = {
      id: merchant.id,
      name: merchant.name,
      email: merchant.email,
      publishableKey: merchant.publishableKey,
    };

    return true;
  }
}
