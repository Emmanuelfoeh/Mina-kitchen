import { headers } from 'next/headers';

import { getVendorFromHostname } from '@/lib/vendor';
import { canServe, type VendorSurface } from '@/lib/vendor-access';
import type { PublicVendor, Vendor } from '@/types';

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
 * Whether this request is on the platform's marketing host.
 *
 * No restaurant is served there, so every vendor accessor answers null — the
 * apex must not quietly wear the flagship restaurant's name and colours while
 * selling the platform.
 */
export async function isMarketingRequest(): Promise<boolean> {
  try {
    const headersList = await headers();
    return headersList.get('x-platform-marketing') === '1';
  } catch {
    return false;
  }
}

/** The platform's own two hosts: the one that sells it and the console. */
function servesNoRestaurant(headersList: Headers): boolean {
  return ['x-platform-marketing', 'x-platform-host'].some(
    name => headersList.get(name) === '1'
  );
}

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
    if (servesNoRestaurant(headersList)) return null;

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

/**
 * The vendor this host belongs to, for **presentation only** — no access gate.
 *
 * Used by the root layout to paint `--brand`. Branding is not authorization:
 * a suspended vendor is closed on the storefront but their own admin stays
 * open, because that is where the page that lifts the suspension lives, and
 * making them fix it inside somebody else's colours is gratuitous. A cancelled
 * vendor's host serves nothing either way, so there is no page here to brand
 * wrongly.
 *
 * Costs no extra query: `getVendorFromHostname` is memoized per request, so
 * this and `getCurrentVendor()` share one lookup.
 *
 * Never use this to decide whether to render content — that is `canServe`.
 */
export async function getBrandVendor(): Promise<Vendor | null> {
  try {
    const headersList = await headers();
    if (servesNoRestaurant(headersList)) return null;

    const hostname = headersList.get('x-vendor-hostname') || 'localhost';
    return await getVendorFromHostname(hostname);
  } catch {
    // Prerender reaches here through `headers()`; an unbranded shell is the
    // right answer, not a build failure.
    return null;
  }
}

/**
 * The subset of a vendor that may cross into the browser on a public page.
 *
 * Exactly what `GET /api/vendor/current` serves, so a record seeded into the
 * client by the server and one fetched from that endpoint are the same shape —
 * otherwise fields present on first paint vanish the moment the query resolves.
 *
 * `plan`, `status` and everything billing stay off this path. Those belong to
 * the vendor, not to their diners, and a component that needs them should ask
 * `/api/admin/vendor`, which is capability-gated. Reading them off the public
 * record is what silently disabled the plan gate and the arrears banner.
 */
export function publicBranding(vendor: Vendor | null): PublicVendor | null {
  if (!vendor) return null;

  return {
    id: vendor.id,
    name: vendor.name,
    subdomain: vendor.subdomain,
    customDomain: vendor.customDomain ?? null,
    logo: vendor.logo,
    primaryColor: vendor.primaryColor,
    secondaryColor: vendor.secondaryColor,
    accentColor: vendor.accentColor,
    businessEmail: vendor.businessEmail,
    businessPhone: vendor.businessPhone,
    description: vendor.description,
    currency: vendor.currency,
  };
}
