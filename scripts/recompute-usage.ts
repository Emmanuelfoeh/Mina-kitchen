import 'dotenv/config';

import { closeDb, db } from '@/lib/db';
import { currentPeriod, recomputeUsage } from '@/lib/plan-limits';

/**
 * Rebuild the monthly order counters from the orders themselves.
 *
 * The counter is a cache, and caches drift — a bad deploy, a manual database
 * edit, a bug. Drift matters here because an over-count stops a paying vendor
 * taking orders for the rest of the month, so the repair has to be something
 * anyone can run, not a function nobody can reach.
 *
 *   pnpm usage:recompute            # every vendor
 *   pnpm usage:recompute <vendorId> # one
 */
async function main() {
  const only = process.argv[2];

  const vendors = await db.vendor.findMany({
    where: only ? { id: only } : {},
    select: { id: true, subdomain: true },
    orderBy: { subdomain: 'asc' },
  });

  if (vendors.length === 0) {
    console.error(only ? `No vendor with id ${only}` : 'No vendors found.');
    process.exitCode = 1;
    return;
  }

  const period = currentPeriod();
  console.log(
    `Recomputing orders for ${period} across ${vendors.length} vendor(s)…`
  );

  for (const vendor of vendors) {
    const before = await db.usageCounter.findUnique({
      where: {
        vendorId_resource_period: {
          vendorId: vendor.id,
          resource: 'ordersPerMonth',
          period,
        },
      },
      select: { count: true },
    });

    const after = await recomputeUsage(vendor.id);
    const drift = after - (before?.count ?? 0);

    console.log(
      `  ${vendor.subdomain.padEnd(24)} ${after}` +
        (before && drift !== 0
          ? `  (was ${before.count}, drift ${drift > 0 ? '+' : ''}${drift})`
          : '')
    );
  }
}

main()
  .catch(error => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(closeDb);
