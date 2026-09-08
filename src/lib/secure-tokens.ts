import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Single-use bearer tokens, for anything emailed as a link.
 *
 * Staff invitations and email verification both hand someone a URL that grants
 * something on click, so both are treated like passwords: a long random value,
 * sent once, and stored only as a hash. A database dump then contains no
 * usable links, and neither do the logs.
 *
 * SHA-256 rather than bcrypt, deliberately. Bcrypt's cost exists to slow down
 * guessing a *low-entropy* human-chosen secret. These carry 256 bits from the
 * CSPRNG, so there is nothing to guess and a fast hash is the right tool; the
 * lookup is also a single indexed equality check rather than a scan-and-compare
 * over every outstanding token.
 */

export interface GeneratedToken {
  /** Goes in the email. Never stored, never logged. */
  token: string;
  /** Goes in the database. */
  tokenHash: string;
  expiresAt: Date;
}

export function generateToken(ttlMs: number, now: Date = new Date()) {
  // base64url so the value survives a URL without escaping — a token mangled
  // by an email client's link rewriting is a support ticket, not an error.
  const token = randomBytes(32).toString('base64url');

  return {
    token,
    tokenHash: hashToken(token),
    expiresAt: new Date(now.getTime() + ttlMs),
  } satisfies GeneratedToken;
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Compare two hashes without leaking, through timing, how much of a guess was
 * right. The lookup is by indexed equality so this matters little in practice,
 * but a constant-time compare costs nothing and removes the question.
 */
export function tokenMatches(token: string, hash: string): boolean {
  const candidate = Buffer.from(hashToken(token), 'hex');
  const expected = Buffer.from(hash, 'hex');
  if (candidate.length !== expected.length) return false;
  return timingSafeEqual(candidate, expected);
}

/** Why a token cannot be used. */
export type TokenState =
  | 'valid'
  | 'consumed'
  | 'revoked'
  | 'expired'
  | 'unknown';

/**
 * Classify a token row.
 *
 * Separated from the handlers so a *page* can tell someone their link expired
 * before asking them to type a password they are about to lose.
 */
export function tokenState(
  row: {
    consumedAt?: Date | null;
    acceptedAt?: Date | null;
    revokedAt?: Date | null;
    expiresAt: Date;
  } | null,
  now: Date = new Date()
): TokenState {
  if (!row) return 'unknown';
  if (row.consumedAt ?? row.acceptedAt) return 'consumed';
  if (row.revokedAt) return 'revoked';
  if (row.expiresAt < now) return 'expired';
  return 'valid';
}
