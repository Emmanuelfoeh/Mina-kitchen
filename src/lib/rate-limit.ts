import { Redis } from '@upstash/redis';
import { Ratelimit } from '@upstash/ratelimit';

/**
 * Shared-store rate limiting.
 *
 * The previous implementation kept counters in a module-level Map. On
 * serverless every instance holds its own copy, so a "10 attempts per 15
 * minutes" limit was really 10 per instance, reset on every cold start — an
 * attacker just had to spread requests. The Map was also never pruned, so a
 * warm instance leaked memory on each distinct client.
 *
 * Backed by Upstash Redis (provisioned through the Vercel Marketplace; Vercel
 * KV itself was sunset in December 2024). Falls back to the in-process counter
 * when Redis is not configured, which is correct for a single-process dev
 * server and for tests, and is reported by /api/health so a misconfigured
 * production deploy is visible rather than silent.
 */

export type RateLimitBackend = 'redis' | 'memory';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  /** Epoch milliseconds when the current window resets. */
  resetTime: number;
  backend: RateLimitBackend;
}

/**
 * Read Upstash credentials.
 *
 * The Vercel Upstash integration injects `KV_REST_API_*` for continuity with
 * the old Vercel KV naming; a direct Upstash setup uses `UPSTASH_REDIS_REST_*`.
 * Accept either.
 */
function readRedisConfig(): { url: string; token: string } | null {
  // Escape hatch for the test suite: `.env` is loaded for every NODE_ENV, so
  // without this a developer's real Upstash credentials would make tests hit
  // the live store — flaky assertions, and real quota consumed.
  if (process.env.RATE_LIMIT_FORCE_MEMORY === '1') return null;

  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;

  if (!url || !token) return null;
  return { url, token };
}

export function isRedisConfigured(): boolean {
  return readRedisConfig() !== null;
}

let redisClient: Redis | null | undefined;

function getRedis(): Redis | null {
  if (redisClient !== undefined) return redisClient;

  const config = readRedisConfig();
  if (!config) {
    redisClient = null;
    if (process.env.NODE_ENV === 'production') {
      // Loud, because in production this means limits are per-instance.
      console.error(
        JSON.stringify({
          level: 'error',
          msg: 'ratelimit.redis_not_configured',
          detail:
            'Rate limiting fell back to in-process counters. Set ' +
            'UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN.',
        })
      );
    }
    return null;
  }

  redisClient = new Redis({ url: config.url, token: config.token });
  return redisClient;
}

// One Ratelimit instance per distinct (limit, window) pair. Building one per
// request would discard the library's internal caching.
const limiters = new Map<string, Ratelimit>();

function getLimiter(maxRequests: number, windowMs: number): Ratelimit | null {
  const redis = getRedis();
  if (!redis) return null;

  const key = `${maxRequests}:${windowMs}`;
  const existing = limiters.get(key);
  if (existing) return existing;

  const limiter = new Ratelimit({
    redis,
    // Sliding window avoids the burst-at-boundary behaviour of a fixed window,
    // which matters most on the login endpoint.
    limiter: Ratelimit.slidingWindow(maxRequests, `${windowMs} ms`),
    prefix: 'rl',
    analytics: false,
  });

  limiters.set(key, limiter);
  return limiter;
}

// ---------------------------------------------------------------------------
// In-process fallback
// ---------------------------------------------------------------------------

interface MemoryEntry {
  count: number;
  resetTime: number;
}

const memoryStore = new Map<string, MemoryEntry>();

/** Drop expired entries so the fallback cannot grow without bound. */
function pruneMemoryStore(now: number): void {
  if (memoryStore.size < 1000) return;
  for (const [key, entry] of memoryStore) {
    if (now > entry.resetTime) memoryStore.delete(key);
  }
}

function checkMemory(
  identifier: string,
  maxRequests: number,
  windowMs: number
): RateLimitResult {
  const now = Date.now();
  pruneMemoryStore(now);

  const key = `${identifier}:${maxRequests}:${windowMs}`;
  const current = memoryStore.get(key);

  if (!current || now > current.resetTime) {
    const resetTime = now + windowMs;
    memoryStore.set(key, { count: 1, resetTime });
    return {
      allowed: true,
      remaining: maxRequests - 1,
      resetTime,
      backend: 'memory',
    };
  }

  if (current.count >= maxRequests) {
    return {
      allowed: false,
      remaining: 0,
      resetTime: current.resetTime,
      backend: 'memory',
    };
  }

  current.count += 1;
  return {
    allowed: true,
    remaining: maxRequests - current.count,
    resetTime: current.resetTime,
    backend: 'memory',
  };
}

/** Test seam: drop all in-process counters. */
export function resetMemoryRateLimits(): void {
  memoryStore.clear();
}

// ---------------------------------------------------------------------------

/**
 * Consume one unit against `identifier`.
 *
 * A Redis outage must not take the site down, so a failed call is treated as
 * allowed and logged — availability over enforcement for a throttle.
 */
export async function consumeRateLimit(
  identifier: string,
  maxRequests: number,
  windowMs: number
): Promise<RateLimitResult> {
  const limiter = getLimiter(maxRequests, windowMs);

  if (!limiter) {
    return checkMemory(identifier, maxRequests, windowMs);
  }

  try {
    const { success, remaining, reset } = await limiter.limit(identifier);
    return {
      allowed: success,
      remaining,
      resetTime: reset,
      backend: 'redis',
    };
  } catch (error) {
    console.error(
      JSON.stringify({
        level: 'error',
        msg: 'ratelimit.redis_error',
        detail: error instanceof Error ? error.message : 'unknown',
      })
    );
    return {
      allowed: true,
      remaining: maxRequests,
      resetTime: Date.now() + windowMs,
      backend: 'memory',
    };
  }
}

/**
 * Count a failed login against a key, returning the running total.
 *
 * Separate from `consumeRateLimit` because the counter is only incremented on
 * failure and cleared on success, which a sliding-window limiter cannot express.
 */
export async function recordFailure(
  key: string,
  windowMs: number
): Promise<number> {
  const redis = getRedis();
  const namespaced = `fail:${key}`;

  if (!redis) {
    const now = Date.now();
    const current = memoryStore.get(namespaced);
    if (!current || now > current.resetTime) {
      memoryStore.set(namespaced, { count: 1, resetTime: now + windowMs });
      return 1;
    }
    current.count += 1;
    return current.count;
  }

  try {
    const count = await redis.incr(namespaced);
    if (count === 1) {
      await redis.pexpire(namespaced, windowMs);
    }
    return count;
  } catch {
    return 0; // Never lock someone out because Redis is unreachable.
  }
}

export async function getFailureCount(key: string): Promise<number> {
  const redis = getRedis();
  const namespaced = `fail:${key}`;

  if (!redis) {
    const entry = memoryStore.get(namespaced);
    if (!entry || Date.now() > entry.resetTime) return 0;
    return entry.count;
  }

  try {
    const value = await redis.get<number>(namespaced);
    return typeof value === 'number' ? value : 0;
  } catch {
    return 0;
  }
}

export async function clearFailures(key: string): Promise<void> {
  const redis = getRedis();
  const namespaced = `fail:${key}`;

  if (!redis) {
    memoryStore.delete(namespaced);
    return;
  }

  try {
    await redis.del(namespaced);
  } catch {
    // A stale counter expires on its own; nothing to do.
  }
}

/**
 * Client IP for throttling.
 *
 * `x-forwarded-for` is a client-controllable list, so take the leftmost entry
 * only when the platform has not already given us a trusted single value.
 * Vercel sets `x-real-ip`; Cloudflare sets `cf-connecting-ip`.
 */
export function getClientIp(request: {
  headers: { get(name: string): string | null };
}): string {
  const trusted =
    request.headers.get('x-real-ip') || request.headers.get('cf-connecting-ip');
  if (trusted) return trusted.trim();

  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }

  return 'unknown';
}
