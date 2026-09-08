import type { VendorPlan } from '@prisma/client';

/**
 * What each plan includes.
 *
 * The plan→feature map used to live inside a React hook, which meant the only
 * thing standing between a STARTER vendor and the ENTERPRISE feature set was
 * the browser not rendering a button. Anyone who opened dev tools and posted
 * to the API directly was limited by nothing at all.
 *
 * This module is the single table, and it is pure — no database, no `next/*`
 * — so the server enforces from it and the client presents from it. The two
 * cannot disagree, because there is only one of them.
 *
 * Enforcement is `assertWithinPlan()` in `plan-limits.ts`, on the write path.
 * The client-side gate stays, but only as presentation: hiding a control
 * someone cannot use is good manners, never a control.
 */

export type PlanFeature =
  | 'basic_menu'
  | 'basic_orders'
  | 'analytics'
  | 'marketing'
  | 'custom_domain'
  | 'advanced_reports'
  | 'api_access'
  | 'white_label'
  | 'priority_support';

/** Things a vendor accumulates, and which a plan caps. */
export type CountedResource =
  | 'menuItems'
  | 'packages'
  | 'staff'
  | 'ordersPerMonth';

/** `null` means unlimited. */
export type PlanLimits = Record<CountedResource, number | null>;

export interface PlanDefinition {
  label: string;
  limits: PlanLimits;
  features: readonly PlanFeature[];
}

const STARTER_FEATURES: readonly PlanFeature[] = [
  'basic_menu',
  'basic_orders',
  'analytics',
];

const PROFESSIONAL_FEATURES: readonly PlanFeature[] = [
  ...STARTER_FEATURES,
  'marketing',
  'custom_domain',
  'advanced_reports',
];

const ENTERPRISE_FEATURES: readonly PlanFeature[] = [
  ...PROFESSIONAL_FEATURES,
  'api_access',
  'white_label',
  'priority_support',
];

export const PLANS: Record<VendorPlan, PlanDefinition> = {
  TRIAL: {
    label: 'Trial',
    limits: {
      menuItems: 25,
      packages: 3,
      staff: 2,
      ordersPerMonth: 100,
    },
    features: ['basic_menu', 'basic_orders'],
  },
  STARTER: {
    label: 'Starter',
    limits: {
      menuItems: 50,
      packages: 5,
      staff: 3,
      ordersPerMonth: 500,
    },
    features: STARTER_FEATURES,
  },
  PROFESSIONAL: {
    label: 'Professional',
    limits: {
      menuItems: 250,
      packages: 25,
      staff: 15,
      ordersPerMonth: 5_000,
    },
    features: PROFESSIONAL_FEATURES,
  },
  ENTERPRISE: {
    label: 'Enterprise',
    limits: {
      menuItems: null,
      packages: null,
      staff: null,
      ordersPerMonth: null,
    },
    features: ENTERPRISE_FEATURES,
  },
};

/**
 * Per-vendor overrides, read from `Vendor.settings`.
 *
 * A platform admin sometimes needs to grant one vendor more room than their
 * plan without inventing a plan for them. `settings.maxMenuItems` and
 * `settings.maxOrders` already existed for exactly this and were read by
 * nothing; they are honoured here rather than being quietly abandoned.
 */
const OVERRIDE_KEYS: Partial<Record<CountedResource, string>> = {
  menuItems: 'maxMenuItems',
  ordersPerMonth: 'maxOrders',
  packages: 'maxPackages',
  staff: 'maxStaff',
};

function readOverride(
  settings: Record<string, unknown> | undefined,
  resource: CountedResource
): number | null | undefined {
  const key = OVERRIDE_KEYS[resource];
  if (!key || !settings) return undefined;

  const value = settings[key];
  // An explicit null is a deliberate "no limit for this vendor".
  if (value === null) return null;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return undefined;
  }
  return value;
}

/**
 * The limit that actually applies: the vendor's override if they have one,
 * otherwise their plan's. `null` means unlimited.
 */
export function limitFor(
  plan: VendorPlan,
  resource: CountedResource,
  settings?: Record<string, unknown>
): number | null {
  const override = readOverride(settings, resource);
  if (override !== undefined) return override;
  return PLANS[plan]?.limits[resource] ?? null;
}

/** Every effective limit for a vendor, for the usage screen. */
export function limitsFor(
  plan: VendorPlan,
  settings?: Record<string, unknown>
): PlanLimits {
  return {
    menuItems: limitFor(plan, 'menuItems', settings),
    packages: limitFor(plan, 'packages', settings),
    staff: limitFor(plan, 'staff', settings),
    ordersPerMonth: limitFor(plan, 'ordersPerMonth', settings),
  };
}

export function planHasFeature(plan: VendorPlan, feature: string): boolean {
  return (
    (PLANS[plan]?.features as readonly string[] | undefined)?.includes(
      feature
    ) ?? false
  );
}

export function featuresFor(plan: VendorPlan): readonly PlanFeature[] {
  return PLANS[plan]?.features ?? [];
}

/** The next plan up, for an upgrade prompt that names somewhere to go. */
const PLAN_ORDER: readonly VendorPlan[] = [
  'TRIAL',
  'STARTER',
  'PROFESSIONAL',
  'ENTERPRISE',
];

export function nextPlanUp(plan: VendorPlan): VendorPlan | null {
  const index = PLAN_ORDER.indexOf(plan);
  if (index < 0 || index === PLAN_ORDER.length - 1) return null;
  return PLAN_ORDER[index + 1];
}

/** The smallest plan that lifts `resource` above `needed`. */
export function planThatAllows(
  resource: CountedResource,
  needed: number
): VendorPlan | null {
  return (
    PLAN_ORDER.find(plan => {
      const limit = PLANS[plan].limits[resource];
      return limit === null || limit >= needed;
    }) ?? null
  );
}

/** Human label for a resource, used in error messages and the usage screen. */
export const RESOURCE_LABELS: Record<CountedResource, string> = {
  menuItems: 'menu items',
  packages: 'packages',
  staff: 'staff members',
  ordersPerMonth: 'orders this month',
};
