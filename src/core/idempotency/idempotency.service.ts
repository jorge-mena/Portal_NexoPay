import {
  Injectable,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { Prisma, IdempotencyStatus } from '@prisma/client';

export interface IdempotencyResult {
  isCached: boolean;
  statusCode?: number;
  responseBody?: any;
}

@Injectable()
export class IdempotencyService {
  // TTL por defecto para llaves de idempotencia (ej: 24 horas)
  private readonly DEFAULT_TTL_HOURS = 24;
  // Timeout para llaves colgadas en PROCESSING (ej: 2 minutos)
  private readonly PROCESSING_TIMEOUT_MS = 2 * 60 * 1000;

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Intenta registrar una nueva llave de idempotencia (soporta accountId o merchantId).
   * Maneja explícitamente el error P2002 de Prisma (Unique Constraint Violation).
   */
  async lockOrFetch(
    key: string,
    entityId: string,
    isMerchant = true,
  ): Promise<IdempotencyResult> {
    if (!key) {
      throw new BadRequestException('Header x-idempotency-key es requerido');
    }

    const now = new Date();
    const expiresAt = new Date(now.getTime() + this.DEFAULT_TTL_HOURS * 60 * 60 * 1000);

    try {
      // Intento de INSERT atómico
      await this.prisma.idempotencyKey.create({
        data: {
          key,
          merchantId: isMerchant ? entityId : null,
          accountId: isMerchant ? null : entityId,
          status: IdempotencyStatus.PROCESSING,
          expiresAt,
        },
      });

      return { isCached: false };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002' // Unique constraint failed on `key`
      ) {
        // La llave ya existe: Evaluamos su estado actual
        return this.handleExistingKey(key, now);
      }
      throw error;
    }
  }

  /**
   * Procesa una llave existente resolviendo bloqueos huérfanos por TTL/Timeout.
   */
  private async handleExistingKey(
    key: string,
    now: Date,
  ): Promise<IdempotencyResult> {
    const existing = await this.prisma.idempotencyKey.findUnique({
      where: { key },
    });

    if (!existing) {
      throw new ConflictException('Error al recuperar estado de idempotencia');
    }

    if (existing.status === IdempotencyStatus.COMPLETED) {
      return {
        isCached: true,
        statusCode: existing.statusCode ?? 200,
        responseBody: existing.responseBody,
      };
    }

    if (existing.status === IdempotencyStatus.PROCESSING) {
      const timeElapsed = now.getTime() - existing.createdAt.getTime();

      // MECANISMO DE DESBLOQUEO / TTL RECOVERY:
      // Si la llave quedó en PROCESSING por más de 2 minutos (debido a un crash del proceso
      // o fallo fatal antes del commit), se considera una transacción abandonada.
      // Permitimos la re-ejecución actualizando el estado y reseteando el timestamp.
      if (timeElapsed > this.PROCESSING_TIMEOUT_MS) {
        await this.prisma.idempotencyKey.update({
          where: { key },
          data: {
            createdAt: now,
            status: IdempotencyStatus.PROCESSING,
          },
        });
        return { isCached: false };
      }

      throw new ConflictException({
        statusCode: 409,
        error: 'IDEMPOTENCY_CONFLICT',
        message:
          'Una solicitud con esta misma x-idempotency-key está en proceso actualmente. Por favor intente más tarde.',
      });
    }

    // Si estaba en FAILED, permitimos reintento reseteando a PROCESSING
    if (existing.status === IdempotencyStatus.FAILED) {
      await this.prisma.idempotencyKey.update({
        where: { key },
        data: {
          status: IdempotencyStatus.PROCESSING,
          createdAt: now,
        },
      });
      return { isCached: false };
    }

    return { isCached: false };
  }

  /**
   * Marca la llave como COMPLETED almacenando la respuesta cacheada.
   */
  async completeKey(
    key: string,
    statusCode: number,
    responseBody: any,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    const db = tx || this.prisma;
    await db.idempotencyKey.update({
      where: { key },
      data: {
        status: IdempotencyStatus.COMPLETED,
        statusCode,
        responseBody,
      },
    });
  }

  /**
   * Marca la llave como FAILED si ocurrió un error irrecuperable.
   */
  async failKey(key: string, tx?: Prisma.TransactionClient): Promise<void> {
    const db = tx || this.prisma;
    await db.idempotencyKey.update({
      where: { key },
      data: {
        status: IdempotencyStatus.FAILED,
      },
    });
  }
}
