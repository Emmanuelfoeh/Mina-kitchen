/**
 * @jest-environment node
 */

import {
  featuresFor,
  limitFor,
  limitsFor,
  nextPlanUp,
  planHasFeature,
  planThatAllows,
  PLANS,
} from '@/lib/plans';

describe('the plan table', () => {
  it('gives every plan a limit for every counted resource', () => {
    for (const [plan, definition] of Object.entries(PLANS)) {
      for (const resource of [
        'menuItems',
        'packages',
        'staff',
        'ordersPerMonth',
      ] as const) {
        const limit = definition.limits[resource];
        // Missing rather than null would read as unlimited by accident.
        expect(limit === null || typeof limit === 'number').toBe(true);
        expect(`${plan}:${resource}`).toBeTruthy();
      }
    }
  });

  it('never shrinks as the plan gets bigger', () => {
    const order = ['TRIAL', 'STARTER', 'PROFESSIONAL', 'ENTERPRISE'] as const;

    for (const resource of ['menuItems', 'packages', 'staff'] as const) {
      for (let i = 1; i < order.length; i++) {
        const lower = PLANS[order[i - 1]].limits[resource];
        const higher = PLANS[order[i]].limits[resource];
        // null is unlimited, so it beats any number.
        if (higher === null) continue;
        expect(lower).not.toBeNull();
        expect(higher).toBeGreaterThanOrEqual(lower as number);
      }
    }
  });

  it('only ever adds features as the plan gets bigger', () => {
    expect(featuresFor('ENTERPRISE')).toEqual(
      expect.arrayContaining([...featuresFor('PROFESSIONAL')])
    );
    expect(featuresFor('PROFESSIONAL')).toEqual(
      expect.arrayContaining([...featuresFor('STARTER')])
    );
  });

  it('keeps paid features off the free plans', () => {
    expect(planHasFeature('STARTER', 'api_access')).toBe(false);
    expect(planHasFeature('STARTER', 'analytics')).toBe(true);
    expect(planHasFeature('ENTERPRISE', 'api_access')).toBe(true);
  });
});

describe('per-vendor overrides', () => {
  it('beats the plan default', () => {
    expect(limitFor('STARTER', 'menuItems')).toBe(50);
    expect(limitFor('STARTER', 'menuItems', { maxMenuItems: 500 })).toBe(500);
  });

  it('reads an explicit null as unlimited', () => {
    expect(limitFor('STARTER', 'menuItems', { maxMenuItems: null })).toBeNull();
  });

  it('ignores rubbish rather than trusting it', () => {
    // A malformed settings blob must not silently unlimit a vendor, nor
    // lock them out with a negative cap.
    for (const bad of ['lots', -1, Number.NaN, {}, true]) {
      expect(limitFor('STARTER', 'menuItems', { maxMenuItems: bad })).toBe(50);
    }
  });

  it('honours the keys that already existed in settings', () => {
    // `maxMenuItems` and `maxOrders` have been in Vendor.settings since
    // multi-tenancy landed, read by nothing.
    const limits = limitsFor('STARTER', { maxMenuItems: 5, maxOrders: 10 });
    expect(limits.menuItems).toBe(5);
    expect(limits.ordersPerMonth).toBe(10);
    expect(limits.packages).toBe(5); // untouched, from the plan
  });
});

describe('pointing at a way out', () => {
  it('names the next plan up', () => {
    expect(nextPlanUp('STARTER')).toBe('PROFESSIONAL');
    expect(nextPlanUp('ENTERPRISE')).toBeNull();
  });

  it('finds the cheapest plan that would fit', () => {
    expect(planThatAllows('menuItems', 51)).toBe('PROFESSIONAL');
    expect(planThatAllows('menuItems', 10)).toBe('TRIAL');
    expect(planThatAllows('menuItems', 10_000)).toBe('ENTERPRISE');
  });
});
