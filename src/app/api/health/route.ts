import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { isRedisConfigured } from '@/lib/rate-limit';

// Always run on request — never cache a health probe.
export const dynamic = 'force-dynamic';

/**
 * Liveness/readiness probe for uptime monitors and load balancers.
 * Returns 200 only when the database is reachable, 503 otherwise.
 *
 * Also reports the rate-limiting backend. Without Redis the limiter falls back
 * to per-instance counters, which still serve traffic but do not actually
 * enforce a shared limit — a monitor should be able to see that rather than
 * discover it during an attack.
 */
export async function GET() {
  const rateLimiting = isRedisConfigured() ? 'redis' : 'in-process';

  try {
    await db.$queryRaw`SELECT 1`;

    const degraded =
      process.env.NODE_ENV === 'production' && rateLimiting !== 'redis';

    return NextResponse.json({
      status: degraded ? 'degraded' : 'ok',
      rateLimiting,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Health check failed:', error);
    return NextResponse.json(
      { status: 'error', error: 'Database unreachable', rateLimiting },
      { status: 503 }
    );
  }
}
