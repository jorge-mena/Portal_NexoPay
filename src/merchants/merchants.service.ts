import { Injectable, Logger, ConflictException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../core/database/prisma.service';
import { DashboardRole } from '@prisma/client';
import { createHash, randomUUID } from 'crypto';
import * as bcrypt from 'bcrypt';

/**
 * Servicio de gestión de comercios y tenencia (Tenancy).
 *
 * ⚠️ REQUISITO ARQUITECTÓNICO OBLIGATORIO PARA DESACTIVACIÓN (isActive = false):
 * Debido a la optimización de lectura en DashboardAuthGuard (donde un cache-hit en Redis
 * hidrata la sesión sin consultar Postgres ni revalidar isActive en cada request), CUALQUIER
 * futura implementación que desactive un Comercio (Merchant) o un usuario de Dashboard (DashboardUser)
 * DEBE estrictamente dentro de la misma transacción de base de datos:
 * 1. Actualizar isActive: false en el Merchant y/o todos los DashboardUser asociados.
 * 2. Incrementar tokenVersion: { increment: 1 } en cada DashboardUser afectado.
 * 3. Invocar activamente RedisAuthCache.invalidateTokenVersion(userId) para cada usuario.
 * Esto garantiza un cache-miss inmediato y el rechazo en el acto del token en la siguiente petición.
 */
@Injectable()
export class MerchantsService {
  private readonly logger = new Logger(MerchantsService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Crea un nuevo merchant con su par de API Keys (publishable + secret)
   * y su usuario de dashboard inicial (MERCHANT_ADMIN).
   *
   * FORMATO DE LA SECRET KEY:
   * sk_live_<merchantId>_<randomHex>
   * Embebe el merchantId (público) dentro de la secret key para permitir
   * la localización en base de datos por ID público sin consultar por el hash del secreto.
   *
   * @returns Merchant creado + secretKey en texto plano y password de dashboard (SOLO ESTA VEZ)
   */
  async createMerchant(name: string, email: string, password?: string) {
    // Verificar que no exista un merchant o dashboard user con el mismo email
    const [existingMerchant, existingUser] = await Promise.all([
      this.prisma.merchant.findUnique({ where: { email } }),
      this.prisma.dashboardUser.findUnique({ where: { email: email.toLowerCase() } }),
    ]);

    if (existingMerchant || existingUser) {
      throw new ConflictException(`Ya existe un merchant o usuario con el email ${email}`);
    }

    // 1. Generar ID único para el merchant
    const id = randomUUID();

    // 2. Generar par de API Keys embebiendo el merchantId
    const publishableKey = `pk_live_${id}_${randomUUID().replace(/-/g, '').substring(0, 8)}`;
    const secretKey = `sk_live_${id}_${randomUUID().replace(/-/g, '')}`;

    // 3. Almacenar SOLO el hash SHA-256 de la secret key
    const secretKeyHash = createHash('sha256').update(secretKey).digest('hex');

    // 4. Preparar contraseña de dashboard humana y su hash resistente a timing attacks
    const dashboardPassword = password || `M3rchant_${id.substring(0, 8)}!`;
    const passwordHash = await bcrypt.hash(dashboardPassword, 12);

    const merchant = await this.prisma.merchant.create({
      data: {
        id,
        name,
        email,
        publishableKey,
        secretKeyHash,
        balance: {
          create: {
            availableBalance: 0,
            pendingBalance: 0,
          },
        },
        dashboardUsers: {
          create: {
            email: email.toLowerCase(),
            passwordHash,
            role: DashboardRole.MERCHANT_ADMIN,
          },
        },
      },
    });

    this.logger.log(
      `[MERCHANT_CREATED] id=${merchant.id}, name=${merchant.name}, publishableKey=${publishableKey}`,
    );

    // RETORNA los secretos en texto plano SOLO ESTA VEZ
    return {
      id: merchant.id,
      name: merchant.name,
      email: merchant.email,
      publishableKey: merchant.publishableKey,
      secretKey, // ⚠️ SOLO SE MUESTRA AQUÍ — NUNCA MÁS
      dashboardUser: {
        email: merchant.email,
        password: dashboardPassword, // ⚠️ SOLO SE MUESTRA AQUÍ — NUNCA MÁS
        role: DashboardRole.MERCHANT_ADMIN,
      },
      isActive: merchant.isActive,
      createdAt: merchant.createdAt,
    };
  }

  async findById(id: string) {
    const merchant = await this.prisma.merchant.findUnique({
      where: { id },
    });

    if (!merchant) {
      throw new NotFoundException(`Merchant con ID ${id} no encontrado`);
    }

    // NUNCA retornar secretKeyHash
    return {
      id: merchant.id,
      name: merchant.name,
      email: merchant.email,
      publishableKey: merchant.publishableKey,
      isActive: merchant.isActive,
      createdAt: merchant.createdAt,
      updatedAt: merchant.updatedAt,
    };
  }

  async findByPublishableKey(publishableKey: string) {
    const merchant = await this.prisma.merchant.findUnique({
      where: { publishableKey },
    });

    if (!merchant) {
      throw new NotFoundException(`Merchant con publishableKey ${publishableKey} no encontrado`);
    }

    return {
      id: merchant.id,
      name: merchant.name,
      email: merchant.email,
      publishableKey: merchant.publishableKey,
      isActive: merchant.isActive,
    };
  }

  /**
   * Lista los comercios con paginación para la vista del administrador de plataforma.
   * EXCLUYE SIEMPRE secretKeyHash y cualquier otro dato sensible.
   */
  async listMerchants(limit = 20, offset = 0) {
    const [merchants, total] = await Promise.all([
      this.prisma.merchant.findMany({
        skip: offset,
        take: limit,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          name: true,
          email: true,
          publishableKey: true,
          isActive: true,
          createdAt: true,
          updatedAt: true,
          balance: {
            select: {
              availableBalance: true,
              pendingBalance: true,
              currency: true,
            },
          },
          // EXCLUIMOS rigurosamente secretKeyHash de la proyección
        },
      }),
      this.prisma.merchant.count(),
    ]);

    return {
      data: merchants,
      total,
      limit,
      offset,
    };
  }
}
