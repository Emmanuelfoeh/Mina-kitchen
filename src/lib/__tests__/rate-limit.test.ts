/**
 * @jest-environment node
 */
import {
  consumeRateLimit,
  recordFailure,
  getFailureCount,
  clearFailures,
  resetMemoryRateLimits,
  isRedisConfigured,
  getClientIp,
} from '../rate-limit';

// These exercise the in-process fallback, which is what runs in dev and CI.
// The Redis path is the same code with a network call swapped in; it is
// covered by the integration behaviour of @upstash/ratelimit rather than here.
beforeEach(() => {
  resetMemoryRateLimits();
  // jest.setup pins the whole suite to the in-process store; this file tests
  // credential detection itself, so it controls the flag directly.
  delete process.env.RATE_LIMIT_FORCE_MEMORY;
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  delete process.env.KV_REST_API_URL;
  delete process.env.KV_REST_API_TOKEN;
});

describe('isRedisConfigured', () => {
  it('is false with no credentials', () => {
    expect(isRedisConfigured()).toBe(false);
  });

  it('accepts the Upstash variable names', () => {
    process.env.UPSTASH_REDIS_REST_URL = 'https://example.upstash.io';
    process.env.UPSTASH_REDIS_REST_TOKEN = 'token';
    expect(isRedisConfigured()).toBe(true);
  });

  it('accepts the KV_REST_API names the Vercel integration injects', () => {
    process.env.KV_REST_API_URL = 'https://example.upstash.io';
    process.env.KV_REST_API_TOKEN = 'token';
    expect(isRedisConfigured()).toBe(true);
  });

  it('needs both halves', () => {
    process.env.UPSTASH_REDIS_REST_URL = 'https://example.upstash.io';
    expect(isRedisConfigured()).toBe(false);
  });
});

describe('consumeRateLimit', () => {
  it('allows up to the limit then refuses', async () => {
    const results = [];
    for (let i = 0; i < 4; i++) {
      results.push(await consumeRateLimit('ip-a', 3, 60_000));
    }

    expect(results.map(r => r.allowed)).toEqual([true, true, true, false]);
    expect(results.map(r => r.remaining)).toEqual([2, 1, 0, 0]);
  });

  it('keeps separate budgets per identifier', async () => {
    await consumeRateLimit('ip-a', 1, 60_000);
    const a = await consumeRateLimit('ip-a', 1, 60_000);
    const b = await consumeRateLimit('ip-b', 1, 60_000);

    expect(a.allowed).toBe(false);
    expect(b.allowed).toBe(true);
  });

  it('keeps separate budgets per limit/window pair', async () => {
    // The login route and the orders route must not share a counter.
    await consumeRateLimit('ip-a', 1, 60_000);
    const sameBudget = await consumeRateLimit('ip-a', 1, 60_000);
    const otherBudget = await consumeRateLimit('ip-a', 20, 60_000);

    expect(sameBudget.allowed).toBe(false);
    expect(otherBudget.allowed).toBe(true);
  });

  it('reports the in-process backend when Redis is absent', async () => {
    const result = await consumeRateLimit('ip-a', 5, 60_000);
    expect(result.backend).toBe('memory');
  });

  it('reports a reset time in the future', async () => {
    const before = Date.now();
    const { resetTime } = await consumeRateLimit('ip-a', 5, 60_000);
    expect(resetTime).toBeGreaterThanOrEqual(before);
    expect(resetTime).toBeLessThanOrEqual(before + 60_000 + 50);
  });

  it('starts a fresh window once the old one expires', async () => {
    await consumeRateLimit('ip-a', 1, 1); // 1ms window
    expect((await consumeRateLimit('ip-a', 1, 1)).allowed).toBe(false);

    await new Promise(resolve => setTimeout(resolve, 5));
    expect((await consumeRateLimit('ip-a', 1, 1)).allowed).toBe(true);
  });
});

describe('failure counters', () => {
  it('counts up and reads back', async () => {
    expect(await getFailureCount('acct')).toBe(0);
    expect(await recordFailure('acct', 60_000)).toBe(1);
    expect(await recordFailure('acct', 60_000)).toBe(2);
    expect(await getFailureCount('acct')).toBe(2);
  });

  it('clears on success', async () => {
    await recordFailure('acct', 60_000);
    await recordFailure('acct', 60_000);
    await clearFailures('acct');
    expect(await getFailureCount('acct')).toBe(0);
  });

  it('keeps accounts independent', async () => {
    await recordFailure('acct-a', 60_000);
    await recordFailure('acct-a', 60_000);
    expect(await getFailureCount('acct-b')).toBe(0);
  });

  it('does not share a namespace with rate limit counters', async () => {
    // A key colliding between the two would let failed logins eat the request
    // budget, or vice versa.
    await recordFailure('same-key', 60_000);
    const limit = await consumeRateLimit('same-key', 5, 60_000);
    expect(limit.remaining).toBe(4);
    expect(await getFailureCount('same-key')).toBe(1);
  });

  it('expires the counter after its window', async () => {
    await recordFailure('acct', 1);
    await new Promise(resolve => setTimeout(resolve, 5));
    expect(await getFailureCount('acct')).toBe(0);
  });
});

describe('getClientIp', () => {
  const req = (headers: Record<string, string>) => ({
    headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
  });

  it('prefers the platform-set x-real-ip over the client-controlled list', () => {
    expect(
      getClientIp(
        req({ 'x-real-ip': '203.0.113.9', 'x-forwarded-for': '1.1.1.1' })
      )
    ).toBe('203.0.113.9');
  });

  it('prefers cf-connecting-ip when present', () => {
    expect(
      getClientIp(
        req({ 'cf-connecting-ip': '203.0.113.7', 'x-forwarded-for': '1.1.1.1' })
      )
    ).toBe('203.0.113.7');
  });

  it('falls back to the leftmost forwarded-for entry', () => {
    expect(
      getClientIp(req({ 'x-forwarded-for': '203.0.113.5, 10.0.0.1, 10.0.0.2' }))
    ).toBe('203.0.113.5');
  });

  it('returns unknown rather than throwing when nothing is present', () => {
    expect(getClientIp(req({}))).toBe('unknown');
  });
});
