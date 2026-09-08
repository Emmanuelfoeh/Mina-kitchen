'use client';

import { useVendorContext } from '@/components/vendor/vendor-provider';
import { vendorAccess } from '@/lib/vendor-access';

/**
 * The one thing a diner needs to be told about a store's standing.
 *
 * `vendorAccess()` has returned a `banner` since the state machine landed, and
 * nothing rendered it — so the value was a feature in name only. A store in
 * arrears keeps trading through its grace period by design, and that is worth
 * a quiet note rather than silence or a closed shop.
 *
 * Deliberately vague about *why*. A diner does not need to know their
 * restaurant's invoice bounced, and saying so on the vendor's own storefront
 * would be humiliating. What they need is not to be surprised if ordering
 * stops working this week.
 */
export function StorefrontNotice() {
  const { vendor } = useVendorContext();
  if (!vendor) return null;

  const { banner } = vendorAccess(vendor);
  if (banner !== 'past_due') return null;

  return (
    <div
      role="status"
      className="bg-amber-50 px-4 py-2 text-center text-sm text-amber-900"
    >
      This store is finishing up some account admin. Ordering may pause shortly
      — if something does not work, please contact them directly.
    </div>
  );
}
