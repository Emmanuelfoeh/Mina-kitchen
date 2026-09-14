'use client';

import { useQuery } from '@tanstack/react-query';
import type { VendorPlan, VendorStatus } from '@prisma/client';

import { apiGet } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';

/**
 * The signed-in vendor's plan and lifecycle status.
 *
 * Fetched from `/api/admin/vendor`, which is capability-gated, rather than
 * from `/api/vendor/current`, which is public and deliberately withholds both.
 *
 * That distinction was being ignored, and it broke the feature gate on
 * `/admin/dashboard`: `useVendorFeature` read `vendor.plan` and
 * `vendor.status` off the public payload, where neither field is ever sent.
 * `plan` fell through to its `'STARTER'` default for every vendor including
 * Enterprise ones, and `canUseFeature()` — which begins by checking the status
 * is ACTIVE or TRIALING — compared `undefined` and so returned **false for
 * everybody, always**. The types said `Vendor`, so nothing complained.
 *
 * This is still presentation only. `src/lib/plans.ts` is what the server
 * enforces from, and it re-checks on every write.
 */
export interface VendorPlanInfo {
  plan: VendorPlan;
  status: VendorStatus;
}

export function useVendorPlan(enabled = true) {
  return useQuery<VendorPlanInfo | null>({
    queryKey: queryKeys.vendor.plan(),
    enabled,
    queryFn: async ({ signal }) => {
      const data = await apiGet<VendorPlanInfo>('/api/admin/vendor', {
        signal,
      });
      return { plan: data.plan, status: data.status };
    },
    // Long-lived: a plan changes at checkout, and the billing panel
    // invalidates this key when it does.
    staleTime: 5 * 60 * 1000,
    // A customer or signed-out visitor gets a 403 here. That is the expected
    // answer on a storefront, not a failure worth retrying.
    retry: false,
  });
}
