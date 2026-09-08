/**
 * @jest-environment node
 */

import {
  isPlanLimit,
  planLimitMessage,
  type PlanLimitBody,
} from '@/lib/plan-limit-client';

const LIMIT: PlanLimitBody = {
  reason: 'plan_limit',
  resource: 'menuItems',
  limit: 50,
  current: 50,
  plan: 'STARTER',
  upgradeTo: 'PROFESSIONAL',
};

describe('recognising a plan limit', () => {
  it('matches a 402 the API actually sent', () => {
    expect(isPlanLimit(402, LIMIT)).toBe(true);
  });

  it('does not mistake other failures for one', () => {
    // A 403 or a 500 must fall through to the caller's own handling rather
    // than being swallowed as "upgrade your plan".
    expect(isPlanLimit(403, LIMIT)).toBe(false);
    expect(isPlanLimit(500, { error: 'boom' })).toBe(false);
    expect(isPlanLimit(402, { error: 'something else' })).toBe(false);
    expect(isPlanLimit(402, null)).toBe(false);
  });
});

describe('what the vendor is told', () => {
  it('names the numbers and where to go', () => {
    const message = planLimitMessage(LIMIT);

    // The whole point: not "something went wrong".
    expect(message).toContain('50 of 50');
    expect(message).toContain('menu items');
    expect(message).toContain('Professional');
  });

  it('falls back sensibly when the body is thin', () => {
    const message = planLimitMessage({ reason: 'plan_limit' });
    expect(message).toMatch(/reached your limit/i);
    expect(message).toMatch(/contact support/i);
  });

  it('says to contact support when there is no bigger plan', () => {
    const message = planLimitMessage({ ...LIMIT, upgradeTo: null });
    expect(message).toMatch(/contact support/i);
    expect(message).not.toMatch(/plan allows more/i);
  });

  it('does not shout the plan name in enum case', () => {
    expect(planLimitMessage(LIMIT)).not.toContain('PROFESSIONAL');
  });
});
