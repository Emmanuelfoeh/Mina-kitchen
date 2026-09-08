import { NextResponse, type NextRequest } from 'next/server';

import { getAuthUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { issueEmailVerification } from '@/lib/email-verification';
import { SecurityHeaders, SecurityMiddleware } from '@/lib/security';
import { getRequestBaseUrl } from '@/lib/vendor-metadata';

/**
 * Send the confirmation email again.
 *
 * Authenticated: signup signs nobody in, but the owner *can* log in — an
 * unverified vendor's admin is reachable precisely so they can finish. Keeping
 * this behind auth means it cannot be used to mail arbitrary addresses.
 *
 * Throttled tightly. Each call invalidates the previous token, so a flood
 * would also be a way to break someone's in-flight link.
 */
export async function POST(request: NextRequest) {
  const validation = await SecurityMiddleware.validateRequest(request, {
    rateLimit: { maxRequests: 3, windowMs: 15 * 60 * 1000 },
  });

  if (!validation.valid) {
    return SecurityHeaders.applyHeaders(
      NextResponse.json(
        { error: validation.error },
        { status: validation.error === 'Rate limit exceeded' ? 429 : 400 }
      )
    );
  }

  const user = await getAuthUser(request);
  if (!user) {
    return NextResponse.json(
      { error: 'Authentication required' },
      { status: 401 }
    );
  }

  const record = await db.user.findUnique({
    where: { id: user.id },
    select: {
      id: true,
      email: true,
      name: true,
      emailVerifiedAt: true,
      vendor: { select: { name: true } },
    },
  });

  if (!record) {
    return NextResponse.json({ error: 'User not found' }, { status: 404 });
  }

  if (record.emailVerifiedAt) {
    return NextResponse.json({
      success: true,
      message: 'That address is already confirmed.',
    });
  }

  const { sent } = await issueEmailVerification({
    user: record,
    baseUrl: await getRequestBaseUrl(),
    vendorName: record.vendor.name,
  });

  if (!sent) {
    return NextResponse.json(
      { error: 'The confirmation email could not be sent.' },
      { status: 502 }
    );
  }

  return SecurityHeaders.applyHeaders(
    NextResponse.json({ success: true, message: 'Confirmation email sent.' })
  );
}
