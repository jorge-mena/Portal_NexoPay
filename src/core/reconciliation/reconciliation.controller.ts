import { Controller, Post, Get, HttpCode, HttpStatus, UseGuards, ConflictException } from '@nestjs/common';
import { ReconciliationService } from './reconciliation.service';
import { PrismaService } from '../database/prisma.service';
import { DashboardAuthGuard } from '../auth/dashboard-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { DashboardRole } from '@prisma/client';

@Controller('reconciliation')
@UseGuards(DashboardAuthGuard)
@Roles(DashboardRole.PLATFORM_ADMIN)
export class ReconciliationController {
  constructor(
    private readonly reconciliationService: ReconciliationService,
    private readonly prisma: PrismaService,
  ) {}

  @Post('run')
  @HttpCode(HttpStatus.OK)
  async triggerManualReconciliation() {
    const result = await this.reconciliationService.runReconciliationWithLock();
    if (result === null) {
      throw new ConflictException({
        statusCode: HttpStatus.CONFLICT,
        error: 'Conflict',
        code: 'RECONCILIATION_ALREADY_RUNNING',
        message: 'Ya hay una conciliación contable en curso ejecutándose en este momento (Advisory Lock ocupado en la base de datos).',
      });
    }
    return result;
  }

  @Get('latest')
  async getLatestSnapshot() {
    return this.prisma.ledgerSnapshot.findFirst({
      orderBy: { snapshotDate: 'desc' },
    });
  }

  @Get('snapshots')
  async getSnapshots() {
    return this.prisma.ledgerSnapshot.findMany({
      orderBy: { snapshotDate: 'desc' },
      take: 50,
    });
  }
}
