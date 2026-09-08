/**
 * @jest-environment node
 */

import type { VendorStatus } from '@prisma/client';

import {
  allowedTransitions,
  assertTransition,
  canTransition,
  trialEndsAt,
  TRIAL_DAYS,
  VendorTransitionError,
} from '@/lib/vendor-status';

describe('the vendor state machine', () => {
  it('walks the happy path from signup to paying', () => {
    expect(canTransition('PENDING_VERIFICATION', 'TRIALING')).toBe(true);
    expect(canTransition('TRIALING', 'ACTIVE')).toBe(true);
  });

  it('will not let a store sell before it is verified', () => {
    // The whole point of PENDING_VERIFICATION: an unproven address cannot
    // shortcut to a live, paying account.
    expect(canTransition('PENDING_VERIFICATION', 'ACTIVE')).toBe(false);
    expect(canTransition('PENDING_VERIFICATION', 'PAST_DUE')).toBe(false);
  });

  it('lets a suspension be lifted', () => {
    // Without this an operator could only ever cancel, which turns a warning
    // into a death sentence.
    expect(canTransition('SUSPENDED', 'ACTIVE')).toBe(true);
    expect(canTransition('SUSPENDED', 'TRIALING')).toBe(true);
  });

  it('treats cancellation as terminal', () => {
    expect(allowedTransitions('CANCELLED')).toEqual([]);
    for (const to of [
      'ACTIVE',
      'TRIALING',
      'PAST_DUE',
      'SUSPENDED',
      'PENDING_VERIFICATION',
    ] as VendorStatus[]) {
      expect(canTransition('CANCELLED', to)).toBe(false);
    }
  });

  it('allows a no-op, so re-sending the current status is not an error', () => {
    expect(canTransition('ACTIVE', 'ACTIVE')).toBe(true);
    expect(canTransition('CANCELLED', 'CANCELLED')).toBe(true);
  });

  it('recovers from arrears without a detour', () => {
    expect(canTransition('PAST_DUE', 'ACTIVE')).toBe(true);
  });

  it('throws with the legal moves named', () => {
    try {
      assertTransition('CANCELLED', 'ACTIVE');
      throw new Error('should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(VendorTransitionError);
      const transition = error as VendorTransitionError;
      expect(transition.from).toBe('CANCELLED');
      expect(transition.to).toBe('ACTIVE');
      expect(transition.message).toMatch(/terminal/);
    }
  });

  it('starts the trial clock from now', () => {
    const now = new Date('2026-01-01T00:00:00Z');
    const ends = trialEndsAt(now);
    const days = (ends.getTime() - now.getTime()) / 86_400_000;
    expect(days).toBe(TRIAL_DAYS);
  });
});
