import type { Vendor } from '@/types';

/**
 * Whether a vendor may be served, and on which surface.
 *
 * This exists because status enforcement used to depend on which helper a route
 * happened to call. `getCurrentVendor()` checked the status and returned null
 * for a suspended vendor; `getAuthUser()` resolved the vendor by hostname and
 * did not check at all. Suspending a vendor therefore blocked some routes and
 * left others working, decided by an implementation detail of each handler.
 *
 * Every caller now asks this module instead, so the rule lives in one table and
 * cannot diverge again.
 */

/**
 * The two audiences a vendor record gates.
 *
 * `storefront` — everything a diner touches: the menu, the cart, checkout,
 * order tracking, and the customer account behind them.
 *
 * `admin` — the vendor's own back office.
 */
export type VendorSurface = 'storefront' | 'admin';

export type VendorClosedReason =
  | 'trial_expired'
  | 'suspended'
  | 'cancelled'
  | null;

export interface VendorAccess {
  storefront: boolean;
  admin: boolean;
  /** Why a surface is closed, for messaging. Null when nothing is closed. */
  reason: VendorClosedReason;
}

/**
 * The access table.
 *
 * | status            | storefront | admin |
 * |-------------------|------------|-------|
 * | TRIAL, in trial   |     yes    |  yes  |
 * | TRIAL, expired    |     no     |  yes  |
 * | ACTIVE            |     yes    |  yes  |
 * | SUSPENDED         |     no     |  yes  |
 * | CANCELLED         |     no     |  no   |
 *
 * The column that looks surprising is `admin` on a suspended or expired vendor,
 * and it is deliberate. Suspension and trial expiry are commercial states, and
 * the vendor's way out of both is a page inside their own admin area. Locking
 * someone out of the screen where they would pay you is how an account is lost
 * rather than recovered. What suspension must do — and now reliably does — is
 * close the storefront, so the vendor stops taking orders they are not entitled
 * to take.
 *
 * `CANCELLED` is the one terminal state: the relationship is over, and both
 * surfaces close.
 *
 * Phase 3 widens `VendorStatus` (PENDING_VERIFICATION, TRIALING, PAST_DUE).
 * When it does, the new rows are added here and nowhere else.
 */
export function vendorAccess(
  vendor: Pick<Vendor, 'status' | 'trialEndsAt'>,
  now: Date = new Date()
): VendorAccess {
  switch (vendor.status) {
    case 'CANCELLED':
      return { storefront: false, admin: false, reason: 'cancelled' };

    case 'SUSPENDED':
      return { storefront: false, admin: true, reason: 'suspended' };

    case 'TRIAL': {
      const expired =
        !!vendor.trialEndsAt && new Date(vendor.trialEndsAt) < now;
      return expired
        ? { storefront: false, admin: true, reason: 'trial_expired' }
        : { storefront: true, admin: true, reason: null };
    }

    case 'ACTIVE':
    default:
      return { storefront: true, admin: true, reason: null };
  }
}

/** Whether this vendor may be served on `surface` right now. */
export function canServe(
  vendor: Pick<Vendor, 'status' | 'trialEndsAt'>,
  surface: VendorSurface,
  now: Date = new Date()
): boolean {
  return vendorAccess(vendor, now)[surface];
}

/**
 * The surface a given role operates on.
 *
 * Used where only the user is known and the handler has not declared a surface
 * — chiefly `getAuthUser`, which authenticates diners and vendor staff through
 * the same path.
 */
export function surfaceForRole(role: string): VendorSurface {
  return role === 'VENDOR_OWNER' || role === 'PLATFORM_ADMIN'
    ? 'admin'
    : 'storefront';
}
