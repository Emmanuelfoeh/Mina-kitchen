import type { VendorStatus } from '@prisma/client';

/**
 * Which status changes are legal.
 *
 * Onboarding, trial expiry, payment failure and termination are all the same
 * kind of event: a transition. Written as a table, the rules are one thing to
 * read and one thing to change. Written as conditionals — which is where they
 * were heading — they end up spread across the signup route, the verification
 * route, the platform admin's PATCH, and eventually a billing webhook, each
 * with its own idea of what is allowed.
 *
 *   PENDING_VERIFICATION → TRIALING → ACTIVE ⇄ PAST_DUE → SUSPENDED → CANCELLED
 *                              ↓                              ↑
 *                          (trial ends, no card) ─────────────┘
 */

const TRANSITIONS: Record<VendorStatus, readonly VendorStatus[]> = {
  // Verification is the only way forward; abandoning the signup is the only
  // way out. A store that never proved its address cannot start selling.
  PENDING_VERIFICATION: ['TRIALING', 'CANCELLED'],

  // Converts by adding payment, or lapses when the trial runs out unpaid.
  TRIALING: ['ACTIVE', 'PAST_DUE', 'SUSPENDED', 'CANCELLED'],

  ACTIVE: ['PAST_DUE', 'SUSPENDED', 'CANCELLED'],

  // Recoverable: a successful payment puts them straight back to ACTIVE.
  PAST_DUE: ['ACTIVE', 'SUSPENDED', 'CANCELLED'],

  // A suspension can be lifted — back to whichever footing they were on.
  // Without this an operator could only ever cancel, which turns a warning
  // into a death sentence.
  SUSPENDED: ['ACTIVE', 'TRIALING', 'PAST_DUE', 'CANCELLED'],

  // Terminal. Reinstating a cancelled vendor means creating a new one, so the
  // question of what happened to the old data is asked rather than assumed.
  CANCELLED: [],
};

export function canTransition(from: VendorStatus, to: VendorStatus): boolean {
  // Setting a status to what it already is is a no-op, not an illegal move —
  // a PATCH that resends the current value should not fail.
  if (from === to) return true;
  return TRANSITIONS[from]?.includes(to) ?? false;
}

export function allowedTransitions(
  from: VendorStatus
): readonly VendorStatus[] {
  return TRANSITIONS[from] ?? [];
}

export class VendorTransitionError extends Error {
  readonly from: VendorStatus;
  readonly to: VendorStatus;
  readonly allowed: readonly VendorStatus[];

  constructor(from: VendorStatus, to: VendorStatus) {
    super(
      `A vendor cannot go from ${from} to ${to}. ` +
        `Allowed from ${from}: ${allowedTransitions(from).join(', ') || 'nothing — it is terminal'}.`
    );
    this.name = 'VendorTransitionError';
    this.from = from;
    this.to = to;
    this.allowed = allowedTransitions(from);
  }
}

export function assertTransition(from: VendorStatus, to: VendorStatus): void {
  if (!canTransition(from, to)) throw new VendorTransitionError(from, to);
}

/** How long a new vendor gets before it has to pay. */
export const TRIAL_DAYS = 14;

export function trialEndsAt(now: Date = new Date()): Date {
  return new Date(now.getTime() + TRIAL_DAYS * 24 * 60 * 60 * 1000);
}
