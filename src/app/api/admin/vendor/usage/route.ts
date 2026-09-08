import { NextResponse, type NextRequest } from 'next/server';

import { usageSnapshot } from '@/lib/plan-limits';
import { featuresFor, nextPlanUp, PLANS, RESOURCE_LABELS } from '@/lib/plans';
import { withVendor } from '@/lib/request-context';

/**
 * What this vendor is using, against what their plan allows.
 *
 * The numbers come from the same functions that enforce on the write path, so
 * the usage screen cannot tell a vendor they have room when the API will
 * refuse the next write.
 */
export const GET = withVendor(
  { capability: 'billing:manage' },
  async (_request: NextRequest, { db, vendor }) => {
    const record = await db.vendor.findFirst({
      where: { id: vendor.id },
      select: { id: true, plan: true, settings: true },
    });

    if (!record) {
      return NextResponse.json({ error: 'Vendor not found' }, { status: 404 });
    }

    const snapshot = await usageSnapshot(record);
    const upgrade = nextPlanUp(record.plan);

    return NextResponse.json({
      success: true,
      data: {
        ...snapshot,
        planLabel: PLANS[record.plan].label,
        features: featuresFor(record.plan),
        labels: RESOURCE_LABELS,
        upgrade: upgrade
          ? {
              plan: upgrade,
              label: PLANS[upgrade].label,
              limits: PLANS[upgrade].limits,
            }
          : null,
      },
    });
  }
);
