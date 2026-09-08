import { db } from '@/lib/db';
import { NotificationService } from '@/lib/notifications';
import {
  generateToken,
  hashToken,
  tokenState,
  type TokenState,
} from '@/lib/secure-tokens';

/**
 * Email verification.
 *
 * Settles a debt the codebase has carried since registration existed: the
 * register route has always answered "Please verify your email" and sent
 * nothing at all. It is also the gate on vendor signup — a store whose owner
 * never proved their address does not start a trial and is not publicly
 * reachable.
 */

export const VERIFICATION_TTL_HOURS = 24;

const TTL_MS = VERIFICATION_TTL_HOURS * 60 * 60 * 1000;

export type VerificationState = TokenState;

export function hashVerificationToken(token: string): string {
  return hashToken(token);
}

export function verificationState(
  row: { consumedAt: Date | null; expiresAt: Date } | null,
  now: Date = new Date()
): VerificationState {
  return tokenState(row, now);
}

export function verificationUrl(baseUrl: string, token: string): string {
  const url = new URL('/auth/verify-email', baseUrl);
  url.searchParams.set('token', token);
  return url.toString();
}

/**
 * Issue a fresh token for a user, and send it.
 *
 * Earlier unconsumed tokens for the same user are deleted first: a person who
 * clicks "resend" three times should not leave three working links behind, and
 * the newest is the one in the mail they are actually looking at.
 *
 * Returns whether the mail went out. The token exists only in that email, so a
 * caller that ignores a `false` leaves someone stuck with no way to proceed.
 */
export async function issueEmailVerification({
  user,
  baseUrl,
  vendorName,
  client = db,
}: {
  user: { id: string; email: string; name: string };
  baseUrl: string;
  vendorName: string;
  client?: typeof db;
}): Promise<{ sent: boolean; expiresAt: Date }> {
  const { token, tokenHash, expiresAt } = generateToken(TTL_MS);

  await client.emailVerificationToken.deleteMany({
    where: { userId: user.id, consumedAt: null },
  });

  await client.emailVerificationToken.create({
    data: {
      tokenHash,
      email: user.email,
      expiresAt,
      userId: user.id,
    },
  });

  const sent = await NotificationService.sendEmailVerification({
    to: user.email,
    name: user.name,
    vendorName,
    verifyUrl: verificationUrl(baseUrl, token),
    expiresAt,
  });

  return { sent, expiresAt };
}
