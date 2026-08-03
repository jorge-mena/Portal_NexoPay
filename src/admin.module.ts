import { Module } from '@nestjs/common';
import { DatabaseModule } from './core/database/database.module';
import { MetricsModule } from './core/metrics/metrics.module';
import { HealthModule } from './core/health/health.module';

@Module({
  imports: [
    DatabaseModule,
    MetricsModule,
    HealthModule,
  ],
})
export class AdminModule {}
