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
 * cannot diverge again. Which *transitions* between statuses are legal is a
 * separate table, in `vendor-status.ts`.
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
  | 'pending_verification'
  | 'not_published'
  | 'trial_expired'
  | 'suspended'
  | 'cancelled'
  | null;

export interface VendorAccess {
  storefront: boolean;
  admin: boolean;
  /** Why a surface is closed, for messaging. Null when nothing is closed. */
  reason: VendorClosedReason;
  /**
   * Serving, but with something the diner should be told — currently only a
   * vendor in arrears, which keeps selling through its grace period.
   */
  banner: 'past_due' | null;
}

/**
 * Everything the access decision needs. Nothing here costs a query.
 *
 * Dates are `null | undefined` because this is called with both shapes: a raw
 * Prisma row (null) and the mapped app-level `Vendor` (undefined). Accepting
 * one and not the other would mean a cast at half the call sites, and a cast
 * is exactly where "is this store open" would eventually go wrong.
 */
interface AccessInput {
  status: Vendor['status'];
  trialEndsAt?: Date | null;
  publishedAt?: Date | null;
}

/**
 * The access table.
 *
 * | status               | storefront   | admin |
 * |----------------------|--------------|-------|
 * | PENDING_VERIFICATION | no           |  yes  |
 * | TRIALING, in trial   | if published |  yes  |
 * | TRIALING, expired    | no           |  yes  |
 * | ACTIVE               | if published |  yes  |
 * | PAST_DUE             | if published |  yes  |
 * | SUSPENDED            | no           |  yes  |
 * | CANCELLED            | no           |  no   |
 *
 * Two columns look surprising and both are deliberate.
 *
 * `admin` stays open on a suspended, lapsed or unpaid vendor because the way
 * out of all three is a page inside their own back office. Locking someone out
 * of the screen where they would pay you is how an account is lost rather than
 * recovered. What suspension must do — and now reliably does — is close the
 * storefront, so the vendor stops taking orders it is not entitled to take.
 *
 * `if published` is the half-built-store rule: a vendor that has verified its
 * email and is happily inside its trial still has nothing to sell until it has
 * a menu. `publishedAt` is what onboarding sets, and until it is set the
 * storefront stays closed however healthy the status looks.
 *
 * `CANCELLED` is the one terminal state: the relationship is over, and both
 * surfaces close.
 */
export function vendorAccess(
  vendor: AccessInput,
  now: Date = new Date()
): VendorAccess {
  const published = !!vendor.publishedAt;

  /** Storefront shut, back office still reachable. */
  const closed = (reason: VendorClosedReason): VendorAccess => ({
    storefront: false,
    admin: true,
    reason,
    banner: null,
  });

  const open = (banner: VendorAccess['banner'] = null): VendorAccess => ({
    storefront: true,
    admin: true,
    reason: null,
    banner,
  });

  switch (vendor.status) {
    case 'CANCELLED':
      return {
        storefront: false,
        admin: false,
        reason: 'cancelled',
        banner: null,
      };

    case 'SUSPENDED':
      return closed('suspended');

    case 'PENDING_VERIFICATION':
      return closed('pending_verification');

    case 'TRIALING': {
      const expired =
        !!vendor.trialEndsAt && new Date(vendor.trialEndsAt) < now;
      if (expired) return closed('trial_expired');
      return published ? open() : closed('not_published');
    }

    case 'PAST_DUE':
      return published ? open('past_due') : closed('not_published');

    case 'ACTIVE':
    default:
      return published ? open() : closed('not_published');
  }
}

/** Whether this vendor may be served on `surface` right now. */
export function canServe(
  vendor: AccessInput,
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
  return role === 'CUSTOMER' ? 'storefront' : 'admin';
}
