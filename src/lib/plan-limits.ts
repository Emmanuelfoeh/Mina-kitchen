import type { VendorPlan } from '@prisma/client';

import { db } from '@/lib/db';
import {
  limitFor,
  limitsFor,
  planThatAllows,
  RESOURCE_LABELS,
  type CountedResource,
  type PlanLimits,
} from '@/lib/plans';
import { safeJsonParse } from '@/lib/query-params';

/**
 * Plan limits, enforced where the write happens.
 *
 * `maxMenuItems` and `maxOrders` have been sitting in `Vendor.settings` since
 * multi-tenancy landed, read by nothing. The only gate was `canUseFeature()`
 * inside a React hook — which is to say, no gate: a vendor who posted to the
 * API directly was limited by nothing at all.
 *
 * The check belongs next to the write, and it has to say enough for the UI to
 * turn it into an upgrade prompt rather than a shrug.
 */

export interface PlanLimitDetail {
  resource: CountedResource;
  /** The cap that applied. Never null here — unlimited does not throw. */
  limit: number;
  /** How many they already had. */
  current: number;
  plan: VendorPlan;
  /** The cheapest plan that would allow this, if any. */
  upgradeTo: VendorPlan | null;
}

/**
 * Raised when a write would take a vendor past their plan.
 *
 * Carries the numbers rather than just a message: a 402 that says "limit
 * reached" leaves the vendor guessing which limit and by how much, and leaves
 * the UI unable to offer anything useful.
 */
export class PlanLimitError extends Error {
  readonly detail: PlanLimitDetail;

  constructor(detail: PlanLimitDetail) {
    const label = RESOURCE_LABELS[detail.resource];
    super(
      `Your ${detail.plan} plan allows ${detail.limit} ${label}; you have ${detail.current}.`
    );
    this.name = 'PlanLimitError';
    this.detail = detail;
  }
}

/** `YYYY-MM` in UTC. Monthly counters reset on the same instant everywhere. */
export function currentPeriod(now: Date = new Date()): string {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Which resources are read from `UsageCounter` rather than counted directly. */
const COUNTER_BACKED: ReadonlySet<CountedResource> = new Set([
  'ordersPerMonth',
]);

function periodFor(resource: CountedResource, now: Date): string {
  return resource === 'ordersPerMonth' ? currentPeriod(now) : 'all';
}

/**
 * How much of `resource` a vendor is currently using.
 *
 * Menu items, packages and staff are counted from the source. They are small,
 * bounded sets behind an index, and a cached number that can drift is a worse
 * trade than the microseconds it saves — an over-count locks a paying vendor
 * out of their own product.
 *
 * Orders are read from the counter, because that one grows without bound and
 * a range count over a year of orders is a real cost on every checkout.
 */
export async function currentUsage(
  vendorId: string,
  resource: CountedResource,
  now: Date = new Date()
): Promise<number> {
  if (COUNTER_BACKED.has(resource)) {
    const counter = await db.usageCounter.findUnique({
      where: {
        vendorId_resource_period: {
          vendorId,
          resource,
          period: periodFor(resource, now),
        },
      },
      select: { count: true },
    });
    return counter?.count ?? 0;
  }

  switch (resource) {
    case 'menuItems':
      return db.menuItem.count({ where: { vendorId } });
    case 'packages':
      return db.package.count({ where: { vendorId } });
    case 'staff':
      // Staff are the people who can get into the admin. Diners are not
      // capacity, and an outstanding invitation is counted because it will
      // become a staff member without anyone checking again.
      return countStaff(vendorId);
    default:
      return 0;
  }
}

async function countStaff(vendorId: string): Promise<number> {
  const [users, invitations] = await Promise.all([
    db.user.count({
      where: { vendorId, role: { in: ['VENDOR_STAFF', 'VENDOR_OWNER'] } },
    }),
    db.vendorInvitation.count({
      where: { vendorId, acceptedAt: null, revokedAt: null },
    }),
  ]);
  return users + invitations;
}

interface VendorForLimits {
  id: string;
  plan: VendorPlan;
  settings: string | Record<string, unknown>;
}

function settingsOf(vendor: VendorForLimits): Record<string, unknown> {
  return typeof vendor.settings === 'string'
    ? safeJsonParse<Record<string, unknown>>(vendor.settings, {})
    : vendor.settings;
}

/**
 * Refuse a write that would take the vendor past their plan.
 *
 * `by` is how many the write adds — usually one, but a bulk import should say
 * so rather than checking once and inserting fifty.
 *
 * `withVendor` turns the thrown `PlanLimitError` into a 402 carrying the
 * numbers, so a handler only has to call this and carry on.
 */
export async function assertWithinPlan(
  vendor: VendorForLimits,
  resource: CountedResource,
  options: { by?: number; now?: Date } = {}
): Promise<void> {
  const by = options.by ?? 1;
  const now = options.now ?? new Date();

  const limit = limitFor(vendor.plan, resource, settingsOf(vendor));
  if (limit === null) return; // unlimited

  const current = await currentUsage(vendor.id, resource, now);
  if (current + by <= limit) return;

  throw new PlanLimitError({
    resource,
    limit,
    current,
    plan: vendor.plan,
    upgradeTo: planThatAllows(resource, current + by),
  });
}

/**
 * Record that `resource` was used, for the counter-backed ones.
 *
 * Takes a client so the caller can pass their transaction: an increment that
 * lands while the order it counts rolls back would spend a vendor's allowance
 * on an order that does not exist.
 */
export async function recordUsage(
  client: Pick<typeof db, 'usageCounter'>,
  vendorId: string,
  resource: CountedResource,
  options: { by?: number; now?: Date } = {}
): Promise<void> {
  if (!COUNTER_BACKED.has(resource)) return;

  const by = options.by ?? 1;
  const period = periodFor(resource, options.now ?? new Date());

  await client.usageCounter.upsert({
    where: { vendorId_resource_period: { vendorId, resource, period } },
    create: { vendorId, resource, period, count: by },
    // `increment` rather than a read-modify-write, so concurrent checkouts do
    // not lose counts to each other.
    update: { count: { increment: by } },
  });
}

export interface UsageSnapshot {
  plan: VendorPlan;
  limits: PlanLimits;
  usage: Record<CountedResource, number>;
  /** Resources at or over their cap. */
  exhausted: CountedResource[];
}

/** Everything the usage screen needs, in one pass. */
export async function usageSnapshot(
  vendor: VendorForLimits,
  now: Date = new Date()
): Promise<UsageSnapshot> {
  const resources: CountedResource[] = [
    'menuItems',
    'packages',
    'staff',
    'ordersPerMonth',
  ];

  const counts = await Promise.all(
    resources.map(resource => currentUsage(vendor.id, resource, now))
  );

  const usage = Object.fromEntries(
    resources.map((resource, index) => [resource, counts[index]])
  ) as Record<CountedResource, number>;

  const limits = limitsFor(vendor.plan, settingsOf(vendor));

  return {
    plan: vendor.plan,
    limits,
    usage,
    exhausted: resources.filter(resource => {
      const limit = limits[resource];
      return limit !== null && usage[resource] >= limit;
    }),
  };
}

/**
 * Rebuild a counter from the source data.
 *
 * A cached count can drift — a failed transaction, a manual database edit, a
 * bug. This is the repair, and the reason drift is an inconvenience rather
 * than something that silently locks a vendor out for a month.
 */
export async function recomputeUsage(
  vendorId: string,
  now: Date = new Date()
): Promise<number> {
  const period = currentPeriod(now);
  const [year, month] = period.split('-').map(Number);
  const start = new Date(Date.UTC(year, month - 1, 1));
  const end = new Date(Date.UTC(year, month, 1));

  const count = await db.order.count({
    where: { vendorId, createdAt: { gte: start, lt: end } },
  });

  await db.usageCounter.upsert({
    where: {
      vendorId_resource_period: {
        vendorId,
        resource: 'ordersPerMonth',
        period,
      },
    },
    create: { vendorId, resource: 'ordersPerMonth', period, count },
    update: { count },
  });

  return count;
}
