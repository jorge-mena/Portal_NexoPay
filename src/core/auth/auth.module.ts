import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ApiKeyAuthGuard } from './api-key-auth.guard';
import { PublishableKeyAuthGuard } from './publishable-key-auth.guard';
import { ClientSecretOrApiKeyGuard } from './client-secret-or-api-key.guard';
import { DashboardAuthGuard } from './dashboard-auth.guard';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { RedisAuthCache } from './redis-auth.cache';

@Global()
@Module({
  imports: [
    JwtModule.register({
      global: true,
      secret: process.env.JWT_SECRET || 'fallback_access_secret_key',
      signOptions: { expiresIn: '15m' },
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    ApiKeyAuthGuard,
    PublishableKeyAuthGuard,
    ClientSecretOrApiKeyGuard,
    DashboardAuthGuard,
    RedisAuthCache,
  ],
  exports: [
    JwtModule,
    AuthService,
    ApiKeyAuthGuard,
    PublishableKeyAuthGuard,
    ClientSecretOrApiKeyGuard,
    DashboardAuthGuard,
    RedisAuthCache,
  ],
})
export class AuthModule {}

