import { NextResponse } from 'next/server';

import { requirePlatformAdmin } from '@/lib/auth';
import { db } from '@/lib/db';

/**
 * How the platform itself is doing.
 *
 * Deliberately cross-vendor, so it uses the unscoped `db` — the one plane
 * where that is the point rather than a mistake.
 *
 * "GMV" here is the value flowing through vendors' storefronts, not platform
 * revenue: the platform charges a subscription and takes no cut of orders
 * (decision 4). Platform revenue is the invoices table.
 */
export const GET = requirePlatformAdmin(async () => {
  const now = new Date();
  const monthStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)
  );
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 86_400_000);
  const sixtyDaysAgo = new Date(now.getTime() - 60 * 86_400_000);

  const [
    byStatus,
    byPlan,
    signupsLast30,
    signupsPrev30,
    publishedCount,
    orderAggregate,
    ordersThisMonth,
    paidThisMonth,
    pendingDomains,
    unpaidVendors,
  ] = await Promise.all([
    db.vendor.groupBy({ by: ['status'], _count: { _all: true } }),
    db.vendor.groupBy({ by: ['plan'], _count: { _all: true } }),
    db.vendor.count({ where: { createdAt: { gte: thirtyDaysAgo } } }),
    db.vendor.count({
      where: { createdAt: { gte: sixtyDaysAgo, lt: thirtyDaysAgo } },
    }),
    db.vendor.count({ where: { publishedAt: { not: null } } }),
    db.order.aggregate({
      _sum: { total: true },
      _count: { _all: true },
      where: { createdAt: { gte: monthStart }, status: { not: 'CANCELLED' } },
    }),
    db.order.count({ where: { createdAt: { gte: monthStart } } }),
    // Grouped by currency, never summed across them: a platform selling in
    // both NGN and GHS would otherwise report one meaningless number, and the
    // amounts are minor units so the addition would look plausible.
    db.invoice.groupBy({
      by: ['currency'],
      _sum: { amount: true },
      _count: { _all: true },
      where: { status: 'PAID', paidAt: { gte: monthStart } },
    }),
    db.domainVerification.count({ where: { status: 'VERIFIED' } }),
    db.vendor.count({ where: { status: { in: ['PAST_DUE', 'SUSPENDED'] } } }),
  ]);

  const counts = (rows: Array<{ _count: { _all: number } }>) =>
    rows.reduce((total, row) => total + row._count._all, 0);

  return NextResponse.json({
    success: true,
    data: {
      vendors: {
        total: counts(byStatus),
        published: publishedCount,
        byStatus: Object.fromEntries(
          byStatus.map(row => [row.status, row._count._all])
        ),
        byPlan: Object.fromEntries(
          byPlan.map(row => [row.plan, row._count._all])
        ),
      },
      signups: {
        last30Days: signupsLast30,
        previous30Days: signupsPrev30,
        // Plain difference rather than a percentage: on small numbers a
        // percentage change reads as drama it has not earned.
        change: signupsLast30 - signupsPrev30,
      },
      // Vendors' own trade. The platform takes no cut of this.
      marketplace: {
        ordersThisMonth,
        grossValueThisMonth: Number(orderAggregate._sum.total ?? 0),
        countedOrders: orderAggregate._count._all,
      },
      // The platform's own income, in minor units, per currency.
      revenue: {
        collectedThisMonth: paidThisMonth.map(row => ({
          currency: row.currency,
          amount: row._sum.amount ?? 0,
          invoices: row._count._all,
        })),
        invoicesPaidThisMonth: paidThisMonth.reduce(
          (total, row) => total + row._count._all,
          0
        ),
      },
      attention: {
        domainsAwaitingActivation: pendingDomains,
        vendorsInArrearsOrSuspended: unpaidVendors,
      },
    },
  });
});
