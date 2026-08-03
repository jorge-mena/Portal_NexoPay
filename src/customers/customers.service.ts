import { Injectable, Logger, ConflictException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../core/database/prisma.service';

@Injectable()
export class CustomersService {
  private readonly logger = new Logger(CustomersService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Crea un cliente dentro del namespace del merchant autenticado.
   *
   * Multi-tenant: Dos merchants distintos pueden tener clientes con el mismo email
   * sin colisionar, gracias al constraint @@unique([merchantId, email]).
   */
  async createCustomer(merchantId: string, email: string, name?: string) {
    try {
      const customer = await this.prisma.customer.create({
        data: {
          merchantId,
          email,
          name,
        },
        include: {
          paymentMethods: true,
        },
      });

      this.logger.log(
        `[CUSTOMER_CREATED] id=${customer.id}, merchantId=${merchantId}, email=${email}`,
      );

      return customer;
    } catch (error: any) {
      // P2002: Unique constraint violation en [merchantId, email]
      if (error?.code === 'P2002') {
        throw new ConflictException(
          `Ya existe un cliente con el email ${email} para este merchant`,
        );
      }
      throw error;
    }
  }

  /**
   * Lista todos los clientes del merchant autenticado.
   * SIEMPRE filtra por merchantId para garantizar aislamiento multi-tenant.
   */
  async findCustomersByMerchant(merchantId: string) {
    return this.prisma.customer.findMany({
      where: { merchantId },
      include: {
        paymentMethods: {
          select: {
            id: true,
            token: true,
            last4: true,
            brand: true,
            expMonth: true,
            expYear: true,
            isDefault: true,
            createdAt: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  /**
   * Busca un cliente específico por ID, verificando que pertenezca al merchant autenticado.
   */
  async findById(merchantId: string, customerId: string) {
    const customer = await this.prisma.customer.findFirst({
      where: {
        id: customerId,
        merchantId, // Filtro de aislamiento multi-tenant
      },
      include: {
        paymentMethods: {
          select: {
            id: true,
            token: true,
            last4: true,
            brand: true,
            expMonth: true,
            expYear: true,
            isDefault: true,
            createdAt: true,
          },
        },
      },
    });

    if (!customer) {
      throw new NotFoundException(
        `Customer con ID ${customerId} no encontrado para este merchant`,
      );
    }

    return customer;
  }
}
