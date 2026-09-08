import { NextResponse, type NextRequest } from 'next/server';

import {
  IMPERSONATION_COOKIE,
  IMPERSONATION_MINUTES,
  impersonationCookieOptions,
  issueImpersonationToken,
  readImpersonationToken,
} from '@/lib/impersonation';
import { logger } from '@/lib/logger';
import { resolveRequestVendor } from '@/lib/auth';

/**
 * Exchange a hand-off ticket for a support session on this host.
 *
 * The platform console cannot set a cookie for a vendor's domain, so it sends
 * the operator here with a sixty-second ticket. This route — running on the
 * vendor's own host — checks it and sets the real thirty-minute cookie.
 *
 * Nothing is granted that the ticket did not already carry: the read-only flag,
 * the actor and the subject all come from the signed token, and the vendor it
 * names must be the vendor this host actually resolves to.
 */
export async function GET(request: NextRequest) {
  const token = new URL(request.url).searchParams.get('token') ?? '';

  const claims = await readImpersonationToken(token, 'handoff');
  if (!claims) {
    // Expired, forged, or a session cookie being replayed as a link.
    return NextResponse.json(
      { error: 'This support link is not valid or has expired.' },
      { status: 401 }
    );
  }

  // The ticket names a vendor; this host must be that vendor. Otherwise a
  // ticket for one store could open a session on another.
  const vendor = await resolveRequestVendor(request);
  if (!vendor || vendor.id !== claims.vendorId) {
    logger.error('impersonation.handoff_wrong_host', {
      expected: claims.vendorId,
      resolved: vendor?.id ?? null,
    });
    return NextResponse.json(
      { error: 'This support link is for a different store.' },
      { status: 403 }
    );
  }

  const session = await issueImpersonationToken(claims, 'session');

  const response = NextResponse.redirect(new URL('/admin', request.url));
  response.cookies.set(
    IMPERSONATION_COOKIE,
    session,
    impersonationCookieOptions(IMPERSONATION_MINUTES * 60)
  );

  logger.info('impersonation.handoff_accepted', {
    actorId: claims.actorId,
    vendorId: claims.vendorId,
    write: claims.write,
  });

  return response;
}
