import { vendorAccess } from '@/lib/vendor-access';
import type { Vendor } from '@/types';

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
 *
 * **This renders on the server, from the vendor the layout already resolved.**
 * It used to read the vendor out of the client context, which is fed by
 * `/api/vendor/current` — an endpoint that deliberately withholds `status`, so
 * `vendorAccess()` was being handed a record with no status at all and the
 * banner could never match. The fix is not to start publishing a restaurant's
 * billing state to the public API; it is to decide here, where the full record
 * already is, and send only the sentence.
 */
export function StorefrontNotice({ vendor }: { vendor: Vendor | null }) {
  if (!vendor) return null;

  const { banner } = vendorAccess(vendor);
  if (banner !== 'past_due') return null;

  return (
    <div
      role="status"
      className="bg-warning-subtle text-warning-fg px-4 py-2 text-center text-sm"
    >
      This store is finishing up some account admin. Ordering may pause shortly
      — if something does not work, please contact them directly.
    </div>
  );
}
