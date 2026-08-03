import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ThrottlerStorage } from '@nestjs/throttler';
import { ThrottlerStorageRecord } from '@nestjs/throttler/dist/throttler-storage-record.interface';
import Redis from 'ioredis';

@Injectable()
export class RedisThrottlerStorage implements ThrottlerStorage, OnModuleDestroy {
  private readonly redis: Redis;

  constructor() {
    const host = process.env.REDIS_HOST || 'localhost';
    const port = parseInt(process.env.REDIS_PORT || '6379', 10);

    this.redis = new Redis({
      host,
      port,
      enableOfflineQueue: false,
    });
  }

  async increment(
    key: string,
    ttl: number, // en milisegundos
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    const redisKey = `throttle:${throttlerName}:${key}`;
    const ttlSeconds = Math.ceil(ttl / 1000);

    const multi = this.redis.multi();
    multi.incr(redisKey);
    multi.ttl(redisKey);

    const results = await multi.exec();

    let totalHits = 1;
    let timeToExpire = ttlSeconds;

    if (results && results[0] && !results[0][0]) {
      totalHits = results[0][1] as number;
    }

    if (results && results[1] && !results[1][0]) {
      timeToExpire = results[1][1] as number;
    }

    if (totalHits === 1 || timeToExpire < 0) {
      await this.redis.expire(redisKey, ttlSeconds);
      timeToExpire = ttlSeconds;
    }

    const isBlocked = totalHits > limit;

    return {
      totalHits,
      timeToExpire: Math.max(timeToExpire, 0),
      isBlocked,
      timeToBlockExpire: isBlocked ? timeToExpire : 0,
    };
  }

  async onModuleDestroy() {
    await this.redis.quit();
  }
}
