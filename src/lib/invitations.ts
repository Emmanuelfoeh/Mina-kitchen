import { createHash, randomBytes, timingSafeEqual } from 'crypto';

/**
 * Staff invitation tokens.
 *
 * The token is a bearer credential: whoever holds it becomes staff at a
 * vendor. So it is treated like a password — a long random value, sent once by
 * email, and stored only as a hash. A database dump then contains no usable
 * invitations, and neither do the logs.
 *
 * SHA-256 rather than bcrypt, deliberately. Bcrypt's cost exists to slow down
 * guessing a *low-entropy* human-chosen secret. This value has 256 bits of
 * entropy from the CSPRNG, so there is nothing to guess and a fast hash is the
 * right tool; the lookup is also a single indexed equality check rather than a
 * scan-and-compare over every open invitation.
 */

/** How long an invitation stays redeemable. */
export const INVITATION_TTL_DAYS = 7;

export interface GeneratedToken {
  /** Sent in the email. Never stored, never logged. */
  token: string;
  /** Stored on the row. */
  tokenHash: string;
  expiresAt: Date;
}

export function generateInvitationToken(
  now: Date = new Date()
): GeneratedToken {
  // base64url so the value survives a URL without escaping — a token mangled
  // by an email client's link rewriting is a support ticket, not an error.
  const token = randomBytes(32).toString('base64url');

  return {
    token,
    tokenHash: hashInvitationToken(token),
    expiresAt: new Date(
      now.getTime() + INVITATION_TTL_DAYS * 24 * 60 * 60 * 1000
    ),
  };
}

export function hashInvitationToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Compare two hashes without leaking, through timing, how much of a guess was
 * right. The lookup is by indexed equality so this matters little in practice,
 * but a constant-time compare costs nothing and removes the question.
 */
export function invitationTokenMatches(token: string, hash: string): boolean {
  const candidate = Buffer.from(hashInvitationToken(token), 'hex');
  const expected = Buffer.from(hash, 'hex');
  if (candidate.length !== expected.length) return false;
  return timingSafeEqual(candidate, expected);
}

export type InvitationState =
  | 'valid'
  | 'accepted'
  | 'revoked'
  | 'expired'
  | 'unknown';

/**
 * Why an invitation cannot be used.
 *
 * Separated from the redemption handler so the accept *page* can tell someone
 * their link expired before asking them to type a password they are about to
 * lose.
 */
export function invitationState(
  invitation: {
    acceptedAt: Date | null;
    revokedAt: Date | null;
    expiresAt: Date;
  } | null,
  now: Date = new Date()
): InvitationState {
  if (!invitation) return 'unknown';
  if (invitation.acceptedAt) return 'accepted';
  if (invitation.revokedAt) return 'revoked';
  if (invitation.expiresAt < now) return 'expired';
  return 'valid';
}

/** The link that goes in the email. */
export function invitationUrl(baseUrl: string, token: string): string {
  const url = new URL('/auth/accept-invitation', baseUrl);
  url.searchParams.set('token', token);
  return url.toString();
}
