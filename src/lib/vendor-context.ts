import { headers } from 'next/headers';

import { getVendorFromHostname } from '@/lib/vendor';
import { canServe, type VendorSurface } from '@/lib/vendor-access';
import type { Vendor } from '@/types';

/**
 * Vendor accessors for Server Components and for route handlers that have not
 * moved to `withVendor()` yet.
 *
 * These read the hostname header middleware set, resolve the vendor, and apply
 * the access table in `vendor-access.ts` — the same table `getAuthUser` uses,
 * so the two cannot disagree about whether a suspended vendor is being served.
 *
 * Prefer `withVendor()` in new route handlers: it resolves the vendor, the user
 * and a vendor-bound Prisma client together, which removes the step where a
 * handler resolves the vendor id and then forgets to filter by it.
 */

/**
 * The current vendor, or null if there is none for this host or it is closed on
 * `surface`.
 *
 * The surface defaults to `storefront` because that is what a Server Component
 * rendering a public page needs, and because defaulting the other way would
 * quietly serve a suspended store's menu.
 */
export async function getCurrentVendor(
  surface: VendorSurface = 'storefront'
): Promise<Vendor | null> {
  try {
    const headersList = await headers();
    const hostname = headersList.get('x-vendor-hostname') || 'localhost';

    const vendor = await getVendorFromHostname(hostname);

    if (!vendor) {
      console.warn(`Vendor not found for hostname: ${hostname}`);
      return null;
    }

    if (!canServe(vendor, surface)) {
      console.warn(
        `Vendor ${vendor.subdomain} is closed on the ${surface} surface ` +
          `(status: ${vendor.status})`
      );
      return null;
    }

    return vendor;
  } catch (error) {
    console.error('Error getting current vendor:', error);
    return null;
  }
}

/** The current vendor's id. See `getCurrentVendor` for the surface default. */
export async function getCurrentVendorId(
  surface: VendorSurface = 'storefront'
): Promise<string | null> {
  const vendor = await getCurrentVendor(surface);
  return vendor?.id || null;
}

/**
 * Require a vendor — throws if there is none or it is closed.
 * Use in code paths where a missing vendor is a programming error.
 */
export async function requireVendor(
  surface: VendorSurface = 'storefront'
): Promise<Vendor> {
  const vendor = await getCurrentVendor(surface);

  if (!vendor) {
    throw new Error('Vendor not found or inactive');
  }

  return vendor;
}

/** The subdomain from headers, without a database query. */
export async function getVendorSubdomain(): Promise<string> {
  const headersList = await headers();
  return headersList.get('x-vendor-subdomain') || 'default';
}
