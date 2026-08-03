import { Module, Global } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { APP_GUARD } from '@nestjs/core';
import { RedisThrottlerStorage } from './redis-throttler.storage';
import { CompositeThrottlerGuard } from './composite-throttler.guard';

@Global()
@Module({
  providers: [RedisThrottlerStorage],
  exports: [RedisThrottlerStorage],
})
export class RedisStorageModule {}

@Global()
@Module({
  imports: [
    RedisStorageModule,
    ThrottlerModule.forRootAsync({
      imports: [RedisStorageModule],
      useFactory: (redisStorage: RedisThrottlerStorage) => ({
        throttlers: [
          {
            name: 'default',
            ttl: parseInt(process.env.THROTTLE_TTL || '60000', 10),
            limit: parseInt(process.env.THROTTLE_LIMIT || '100', 10),
          },
        ],
        storage: redisStorage,
      }),
      inject: [RedisThrottlerStorage],
    }),
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: CompositeThrottlerGuard,
    },
  ],
})
export class CustomThrottlerModule {}
