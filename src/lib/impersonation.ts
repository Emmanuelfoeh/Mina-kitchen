import { SignJWT, jwtVerify } from 'jose';

import { getJwtSecret } from '@/lib/auth';

/**
 * "View as vendor", for support.
 *
 * The reason this is offerable at all is that the audit log has existed since
 * Phase 1: every privileged action records who really did it, and an
 * impersonated one records the platform admin rather than the vendor whose
 * screen they were looking at. Without that, this feature would be a way to
 * take actions nobody can be held to.
 *
 * Three properties the design leans on:
 *
 *  - **Short-lived.** Thirty minutes. A support session left open in a tab is
 *    not a standing grant.
 *  - **Read-only by default.** Writes need a second, explicit confirmation, so
 *    looking at a vendor's orders cannot become changing them by a misclick.
 *  - **The actor never changes.** The token carries the real admin's id
 *    alongside the vendor's, and `actorId` in every audit row stays the person.
 */

export const IMPERSONATION_MINUTES = 30;

export interface ImpersonationClaims {
  /** The platform admin doing the looking. Never the vendor. */
  actorId: string;
  actorEmail: string;
  /** The vendor being viewed. */
  vendorId: string;
  /** The vendor-side user whose view is being borrowed. */
  subjectUserId: string;
  subjectEmail: string;
  /** False unless the admin explicitly asked to be able to write. */
  write: boolean;
}

/**
 * Mint an impersonation token.
 *
 * Kept in its own cookie rather than replacing `auth-token`: a support session
 * must not sign the admin out of their own, and ending it must not require
 * logging back in.
 */
export async function issueImpersonationToken(
  claims: ImpersonationClaims
): Promise<string> {
  return new SignJWT({
    impersonation: true,
    actorId: claims.actorId,
    actorEmail: claims.actorEmail,
    vendorId: claims.vendorId,
    // `userId` matches the shape `getAuthUser` reads, so the vendor's own
    // handlers need no special case to serve an impersonated request.
    userId: claims.subjectUserId,
    subjectEmail: claims.subjectEmail,
    write: claims.write,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${IMPERSONATION_MINUTES}m`)
    .sign(getJwtSecret());
}

export async function readImpersonationToken(
  token: string | undefined
): Promise<ImpersonationClaims | null> {
  if (!token) return null;

  try {
    const { payload } = await jwtVerify(token, getJwtSecret());

    if (payload.impersonation !== true) return null;
    if (
      typeof payload.actorId !== 'string' ||
      typeof payload.vendorId !== 'string' ||
      typeof payload.userId !== 'string'
    ) {
      return null;
    }

    return {
      actorId: payload.actorId,
      actorEmail: String(payload.actorEmail ?? ''),
      vendorId: payload.vendorId,
      subjectUserId: payload.userId,
      subjectEmail: String(payload.subjectEmail ?? ''),
      write: payload.write === true,
    };
  } catch {
    // Expired or forged. Either way it is not a session.
    return null;
  }
}

export const IMPERSONATION_COOKIE = 'impersonation-token';

/** Cookie options, shared by the start and stop routes so they cannot drift. */
export function impersonationCookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    maxAge: maxAgeSeconds,
    path: '/',
  };
}
