import {
  generateToken,
  hashToken,
  tokenMatches,
  tokenState,
  type GeneratedToken,
  type TokenState,
} from '@/lib/secure-tokens';

/**
 * Staff invitation tokens.
 *
 * The primitives live in `secure-tokens.ts`, shared with email verification;
 * this module is the invitation-shaped view of them.
 */

/** How long an invitation stays redeemable. */
export const INVITATION_TTL_DAYS = 7;

const INVITATION_TTL_MS = INVITATION_TTL_DAYS * 24 * 60 * 60 * 1000;

export function generateInvitationToken(
  now: Date = new Date()
): GeneratedToken {
  return generateToken(INVITATION_TTL_MS, now);
}

export const hashInvitationToken = hashToken;
export const invitationTokenMatches = tokenMatches;

/** `consumed` is reported as `accepted` — the word the invitation UI uses. */
export type InvitationState = TokenState | 'accepted';

export function invitationState(
  invitation: {
    acceptedAt: Date | null;
    revokedAt: Date | null;
    expiresAt: Date;
  } | null,
  now: Date = new Date()
): InvitationState {
  const state = tokenState(invitation, now);
  return state === 'consumed' ? 'accepted' : state;
}

/** The link that goes in the email. */
export function invitationUrl(baseUrl: string, token: string): string {
  const url = new URL('/auth/accept-invitation', baseUrl);
  url.searchParams.set('token', token);
  return url.toString();
}
