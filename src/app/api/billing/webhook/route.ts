import { NextResponse, type NextRequest } from 'next/server';

import { handleWebhook } from '@/lib/billing/service';
import { logger } from '@/lib/logger';

/**
 * The provider's callback.
 *
 * Deliberately not wrapped in `withVendor`: the caller is Paystack, not a
 * browser on a vendor's host, so there is no vendor to resolve from the
 * hostname and no session to authenticate. The signature is the credential,
 * and the vendor is attributed from the event itself.
 *
 * The body is read with `request.text()` and never parsed before hashing —
 * the signature covers the exact bytes sent, and a framework that helpfully
 * re-serialises the JSON first is the classic reason every signature fails.
 */
export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  const signature = request.headers.get('x-paystack-signature');

  try {
    const outcome = await handleWebhook(rawBody, signature, request);

    if (outcome.status === 'invalid') {
      // 401 rather than 400: this is a failed credential, and saying so
      // plainly is more useful in a provider's delivery log.
      return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
    }

    // Everything else is 200, including duplicates and events about vendors
    // we do not have. A non-2xx tells the provider to retry, and asking it to
    // retry something we can never process is a queue that never drains.
    return NextResponse.json({ received: true, status: outcome.status });
  } catch (error) {
    // A genuine failure on our side. This one *should* be retried.
    logger.error('billing.webhook_failed', {
      error: error instanceof Error ? error.message : String(error),
    });
    return NextResponse.json(
      { error: 'Could not process the event' },
      { status: 500 }
    );
  }
}
