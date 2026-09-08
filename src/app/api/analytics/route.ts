import { NextRequest, NextResponse, after } from 'next/server';
import { z } from 'zod';

import { SecurityMiddleware } from '@/lib/security';
import { getCurrentVendor } from '@/lib/vendor-context';

/**
 * Analytics event collection.
 *
 * Public and unauthenticated by nature — the browser posts here. That makes
 * every field attacker-controlled, so the payload is schema-validated with hard
 * length caps, the endpoint is rate limited, and nothing from the body is
 * logged: it used to `console.log` whole enriched payloads unconditionally in
 * production, which is log injection and an unbounded log bill.
 */

/** How long to wait on the optional forwarding webhook before giving up. */
const WEBHOOK_TIMEOUT_MS = 3000;

const analyticsEventSchema = z.object({
  event: z.string().min(1).max(64),
  category: z.string().min(1).max(64),
  action: z.string().min(1).max(64),
  label: z.string().max(200).optional(),
  value: z.number().finite().optional(),
  custom_parameters: z.record(z.string().max(64), z.unknown()).optional(),
  timestamp: z.number().finite().optional(),
  session_id: z.string().max(128).optional(),
  user_agent: z.string().max(512).optional(),
  page_url: z.string().max(2048).optional(),
});

type AnalyticsEvent = z.infer<typeof analyticsEventSchema>;

export async function POST(request: NextRequest) {
  try {
    // Generous, because legitimate clients emit several events per page view,
    // but bounded so a script cannot drive unlimited outbound webhook calls.
    const validation = await SecurityMiddleware.validateRequest(request, {
      rateLimit: { maxRequests: 120, windowMs: 60 * 1000 },
    });

    if (!validation.valid) {
      return NextResponse.json(
        { success: false, error: validation.error },
        { status: 429 }
      );
    }

    const body = await request.json();
    const event = analyticsEventSchema.parse(body);

    // Forwarding happens after the response: the browser should never wait on
    // a third-party analytics sink.
    after(() => forwardEvent(event));

    return NextResponse.json({ success: true }, { status: 202 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { success: false, error: 'Invalid analytics payload' },
        { status: 400 }
      );
    }

    // Log the failure, never the payload.
    console.error(
      JSON.stringify({
        level: 'error',
        msg: 'analytics.request_failed',
        detail: error instanceof Error ? error.message : 'unknown',
      })
    );
    return NextResponse.json(
      { success: false, error: 'Failed to process analytics event' },
      { status: 500 }
    );
  }
}

/**
 * Forward to an external sink when one is configured.
 *
 * The fetch is bounded by an AbortSignal: without it a slow or hanging endpoint
 * held a serverless invocation open for its full timeout, once per event.
 */
async function forwardEvent(event: AnalyticsEvent): Promise<void> {
  const url = process.env.ANALYTICS_WEBHOOK_URL;
  if (!url) return;

  try {
    await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(process.env.ANALYTICS_WEBHOOK_TOKEN
          ? { Authorization: `Bearer ${process.env.ANALYTICS_WEBHOOK_TOKEN}` }
          : {}),
      },
      body: JSON.stringify(event),
      signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
    });
  } catch (error) {
    console.error(
      JSON.stringify({
        level: 'error',
        msg: 'analytics.webhook_failed',
        // The event name is ours; the rest of the payload is not logged.
        event: event.event,
        detail: error instanceof Error ? error.message : 'unknown',
      })
    );
  }
}

/**
 * CORS preflight.
 *
 * Scoped to the requesting vendor's own origin. The previous handler answered
 * `Access-Control-Allow-Origin: *`, advertising the endpoint to any site.
 */
export async function OPTIONS(request: NextRequest) {
  const origin = request.headers.get('origin');
  const vendor = await getCurrentVendor();

  const allowed =
    origin &&
    vendor &&
    isVendorOrigin(origin, vendor.subdomain, vendor.customDomain);

  return new NextResponse(null, {
    status: 204,
    headers: allowed
      ? {
          'Access-Control-Allow-Origin': origin,
          'Access-Control-Allow-Methods': 'POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
          'Access-Control-Max-Age': '86400',
          Vary: 'Origin',
        }
      : { Vary: 'Origin' },
  });
}

function isVendorOrigin(
  origin: string,
  subdomain: string,
  customDomain?: string
): boolean {
  try {
    const host = new URL(origin).hostname;
    if (customDomain && host === customDomain) return true;
    if (host === 'localhost' || host === '127.0.0.1') return true;
    return host.split('.')[0] === subdomain;
  } catch {
    return false;
  }
}
