import { cache } from 'react';

import { db } from './db';
import type { Vendor } from '@/types';

/**
 * Vendor resolution.
 *
 * This runs on effectively every request: `getAuthUser` resolves the vendor to
 * bind a token to its store, and most handlers then call `getCurrentVendorId`,
 * which resolved it again. Worse, each resolution issued two queries — one by
 * custom domain, then one by subdomain after the first missed. An authenticated
 * request could reach the database six times before touching its own data.
 *
 * Two changes remove that, without caching anything across requests:
 *
 *   1. One query per resolution instead of two (`fetchVendorForHost`).
 *   2. React's `cache()` memoizes per request, so the several callers within a
 *      single handler or render share one lookup.
 *
 * Net effect: up to six queries down to one, and the row is never stale.
 *
 * Cross-request caching is deliberately *not* used here. Next 16 redefined
 * `revalidateTag` as stale-while-revalidate and moved immediate invalidation to
 * `updateTag`, which route handlers cannot call — so a suspended or cancelled
 * vendor could keep being served after an admin suspends it. `unstable_cache`
 * is also deprecated in favour of `use cache`, which needs the Cache Components
 * flag. Revisit as part of that migration, when invalidation can be made exact.
 */

/**
 * Extract vendor subdomain from hostname
 * Examples:
 * - jollofhub.minakitchen.com -> jollofhub
 * - default.localhost:3000 -> default
 * - minakitchen.com -> default
 */
export function extractSubdomain(hostname: string): string {
  // Remove port if present
  const host = hostname.split(':')[0];

  // For localhost, treat as default vendor
  if (host === 'localhost' || host === '127.0.0.1') {
    return 'default';
  }

  // Split by dots
  const parts = host.split('.');

  // If only domain (e.g., minakitchen.com), use default
  if (parts.length <= 2) {
    return 'default';
  }

  // Return first part as subdomain (e.g., jollofhub from jollofhub.minakitchen.com)
  return parts[0];
}

type VendorRow = NonNullable<Awaited<ReturnType<typeof db.vendor.findUnique>>>;

function toVendor(vendor: VendorRow): Vendor {
  let settings: Record<string, unknown>;
  try {
    settings = JSON.parse(vendor.settings);
  } catch {
    // A malformed settings blob must not take the whole store offline.
    console.error(
      JSON.stringify({
        level: 'error',
        msg: 'vendor.settings_parse_failed',
        vendorId: vendor.id,
      })
    );
    settings = {};
  }

  return {
    id: vendor.id,
    name: vendor.name,
    subdomain: vendor.subdomain,
    customDomain: vendor.customDomain || undefined,
    logo: vendor.logo || undefined,
    primaryColor: vendor.primaryColor,
    secondaryColor: vendor.secondaryColor,
    accentColor: vendor.accentColor,
    businessEmail: vendor.businessEmail,
    businessPhone: vendor.businessPhone,
    description: vendor.description || undefined,
    // Not `|| DEFAULT_CURRENCY`: the column is NOT NULL with a default, so an
    // empty value here would mean the row was written by something that
    // bypassed both, and quietly substituting a currency for a price is the
    // failure this whole change exists to remove. `safeCurrency` at the
    // formatting edge is the one place that decides.
    currency: vendor.currency,
    plan: vendor.plan as Vendor['plan'],
    status: vendor.status as Vendor['status'],
    trialEndsAt: vendor.trialEndsAt || undefined,
    billingCycle: vendor.billingCycle as Vendor['billingCycle'],
    // Onboarding and lifecycle. `publishedAt` in particular must survive this
    // mapping: it gates the storefront, and dropping it here closes every
    // store — the access table would see undefined and read it as unpublished.
    ownerId: vendor.ownerId || undefined,
    onboardingStep: vendor.onboardingStep || undefined,
    publishedAt: vendor.publishedAt || undefined,
    suspendedAt: vendor.suspendedAt || undefined,
    suspendedReason: vendor.suspendedReason || undefined,
    settings,
    createdAt: vendor.createdAt,
    updatedAt: vendor.updatedAt,
  };
}

/**
 * Get vendor by subdomain
 */
export const getVendorBySubdomain = cache(
  async (subdomain: string): Promise<Vendor | null> => {
    try {
      const vendor = await db.vendor.findUnique({ where: { subdomain } });
      return vendor ? toVendor(vendor) : null;
    } catch (error) {
      console.error('Error fetching vendor:', error);
      return null;
    }
  }
);

/**
 * Get vendor by custom domain
 */
export const getVendorByDomain = cache(
  async (domain: string): Promise<Vendor | null> => {
    try {
      const vendor = await db.vendor.findUnique({
        where: { customDomain: domain },
      });
      return vendor ? toVendor(vendor) : null;
    } catch (error) {
      console.error('Error fetching vendor by domain:', error);
      return null;
    }
  }
);

/**
 * Get vendor from request hostname.
 *
 * A custom domain wins over a subdomain, but both are fetched in one query
 * rather than one after the other — the subdomain path is the common case, so
 * the custom-domain lookup almost always missed and cost a round trip.
 */
export const getVendorFromHostname = cache(
  async (hostname: string): Promise<Vendor | null> => {
    const host = hostname.split(':')[0];
    if (!host) return null;

    const subdomain = extractSubdomain(host);

    try {
      const candidates = await db.vendor.findMany({
        where: {
          OR: [{ customDomain: host }, { subdomain }],
        },
        take: 2,
      });

      // Resolve precedence explicitly: OR gives no ordering guarantee, and a
      // custom domain must beat a subdomain that happens to match too.
      const match =
        candidates.find(t => t.customDomain === host) ??
        candidates.find(t => t.subdomain === subdomain);

      return match ? toVendor(match) : null;
    } catch (error) {
      console.error('Error resolving vendor for hostname:', error);
      return null;
    }
  }
);

/**
 * Get default vendor (for backward compatibility)
 */
export async function getDefaultVendor(): Promise<Vendor | null> {
  return getVendorBySubdomain('default');
}
