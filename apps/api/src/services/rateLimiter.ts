import { randomUUID } from 'node:crypto';
import type { Redis } from 'ioredis';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterMs: number;
}

export interface RateLimiter {
  consume(key: string, limit: number, windowMs: number): Promise<RateLimitResult>;
}

const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]

redis.call('ZREMRANGEBYSCORE', key, 0, now - window)
local count = redis.call('ZCARD', key)

-- Count every attempt (including rejected ones) in the rolling window
redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, window)

if count >= limit then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local retryAfter = window
  if oldest[2] then
    retryAfter = math.max(1, window - (now - tonumber(oldest[2])))
  end
  return {0, 0, retryAfter}
end

return {1, limit - count - 1, 0}
`;

export class RedisSlidingWindowRateLimiter implements RateLimiter {
  constructor(
    private readonly redis: Redis,
    private readonly prefix = process.env.REDIS_KEY_PREFIX ?? 'krikbuzz:'
  ) {}

  async consume(key: string, limit: number, windowMs: number): Promise<RateLimitResult> {
    const now = Date.now();
    const member = `${now}:${randomUUID()}`;
    const res = (await this.redis.eval(
      SLIDING_WINDOW_LUA,
      1,
      `${this.prefix}rl:${key}`,
      String(now),
      String(windowMs),
      String(limit),
      member
    )) as [number, number, number];

    return {
      allowed: res[0] === 1,
      remaining: Math.max(0, Number(res[1])),
      retryAfterMs: Number(res[2])
    };
  }
}

export class InMemorySlidingWindowRateLimiter implements RateLimiter {
  private readonly buckets = new Map<string, number[]>();

  async consume(key: string, limit: number, windowMs: number): Promise<RateLimitResult> {
    const now = Date.now();
    const cutoff = now - windowMs;
    const timestamps = (this.buckets.get(key) ?? []).filter((ts) => ts > cutoff);

    // Count every attempt (including rejected ones)
    const wasOverLimit = timestamps.length >= limit;
    timestamps.push(now);
    this.buckets.set(key, timestamps);

    if (wasOverLimit) {
      const oldest = timestamps[0] ?? now;
      return {
        allowed: false,
        remaining: 0,
        retryAfterMs: Math.max(1, windowMs - (now - oldest))
      };
    }

    return {
      allowed: true,
      remaining: Math.max(0, limit - timestamps.length),
      retryAfterMs: 0
    };
  }
}
