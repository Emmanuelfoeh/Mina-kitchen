import { timingSafeEqual } from 'node:crypto';

import { NextResponse, type NextRequest } from 'next/server';

import { runBillingSweep } from '@/lib/billing/sweep';
import { logger } from '@/lib/logger';

/**
 * The sweep, over HTTP, for schedulers that can only make a request.
 *
 * Guarded by a shared secret rather than a session: the caller is a cron
 * runner, not a person. Vercel Cron sends `Authorization: Bearer $CRON_SECRET`,
 * which is the shape checked here.
 *
 * Fails closed. With no `CRON_SECRET` configured the endpoint is off, rather
 * than open — an unauthenticated endpoint that can suspend vendors is a worse
 * outcome than a sweep that does not run.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET ?? '';

  if (!secret) {
    return NextResponse.json(
      {
        error:
          'CRON_SECRET is not configured, so the scheduled sweep is disabled.',
      },
      { status: 503 }
    );
  }

  const offered = request.headers.get('authorization') ?? '';
  if (!matches(offered, `Bearer ${secret}`)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const result = await runBillingSweep();
    return NextResponse.json({ success: true, data: result });
  } catch (error) {
    logger.error('billing.sweep_failed', {
      error: error instanceof Error ? error.message : String(error),
    });
    return NextResponse.json({ error: 'Sweep failed' }, { status: 500 });
  }
}

function matches(offered: string, expected: string): boolean {
  const a = Buffer.from(offered, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  // Compared in constant time, and length-checked first because
  // timingSafeEqual throws on a mismatch.
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
