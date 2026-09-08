import { cache } from 'react';

import { db } from './db';
import type { Tenant } from '@/types';

/**
 * Tenant resolution.
 *
 * This runs on effectively every request: `getAuthUser` resolves the tenant to
 * bind a token to its store, and most handlers then call `getCurrentTenantId`,
 * which resolved it again. Worse, each resolution issued two queries — one by
 * custom domain, then one by subdomain after the first missed. An authenticated
 * request could reach the database six times before touching its own data.
 *
 * Two changes remove that, without caching anything across requests:
 *
 *   1. One query per resolution instead of two (`fetchTenantForHost`).
 *   2. React's `cache()` memoizes per request, so the several callers within a
 *      single handler or render share one lookup.
 *
 * Net effect: up to six queries down to one, and the row is never stale.
 *
 * Cross-request caching is deliberately *not* used here. Next 16 redefined
 * `revalidateTag` as stale-while-revalidate and moved immediate invalidation to
 * `updateTag`, which route handlers cannot call — so a suspended or cancelled
 * tenant could keep being served after an admin suspends it. `unstable_cache`
 * is also deprecated in favour of `use cache`, which needs the Cache Components
 * flag. Revisit as part of that migration, when invalidation can be made exact.
 */

/**
 * Extract tenant subdomain from hostname
 * Examples:
 * - jollofhub.minakitchen.com -> jollofhub
 * - default.localhost:3000 -> default
 * - minakitchen.com -> default
 */
export function extractSubdomain(hostname: string): string {
  // Remove port if present
  const host = hostname.split(':')[0];

  // For localhost, treat as default tenant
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

type TenantRow = NonNullable<Awaited<ReturnType<typeof db.tenant.findUnique>>>;

function toTenant(tenant: TenantRow): Tenant {
  let settings: Record<string, unknown>;
  try {
    settings = JSON.parse(tenant.settings);
  } catch {
    // A malformed settings blob must not take the whole store offline.
    console.error(
      JSON.stringify({
        level: 'error',
        msg: 'tenant.settings_parse_failed',
        tenantId: tenant.id,
      })
    );
    settings = {};
  }

  return {
    id: tenant.id,
    name: tenant.name,
    subdomain: tenant.subdomain,
    customDomain: tenant.customDomain || undefined,
    logo: tenant.logo || undefined,
    primaryColor: tenant.primaryColor,
    secondaryColor: tenant.secondaryColor,
    accentColor: tenant.accentColor,
    businessEmail: tenant.businessEmail,
    businessPhone: tenant.businessPhone,
    description: tenant.description || undefined,
    plan: tenant.plan as Tenant['plan'],
    status: tenant.status as Tenant['status'],
    trialEndsAt: tenant.trialEndsAt || undefined,
    billingCycle: tenant.billingCycle as Tenant['billingCycle'],
    settings,
    createdAt: tenant.createdAt,
    updatedAt: tenant.updatedAt,
  };
}

/**
 * Get tenant by subdomain
 */
export const getTenantBySubdomain = cache(
  async (subdomain: string): Promise<Tenant | null> => {
    try {
      const tenant = await db.tenant.findUnique({ where: { subdomain } });
      return tenant ? toTenant(tenant) : null;
    } catch (error) {
      console.error('Error fetching tenant:', error);
      return null;
    }
  }
);

/**
 * Get tenant by custom domain
 */
export const getTenantByDomain = cache(
  async (domain: string): Promise<Tenant | null> => {
    try {
      const tenant = await db.tenant.findUnique({
        where: { customDomain: domain },
      });
      return tenant ? toTenant(tenant) : null;
    } catch (error) {
      console.error('Error fetching tenant by domain:', error);
      return null;
    }
  }
);

/**
 * Get tenant from request hostname.
 *
 * A custom domain wins over a subdomain, but both are fetched in one query
 * rather than one after the other — the subdomain path is the common case, so
 * the custom-domain lookup almost always missed and cost a round trip.
 */
export const getTenantFromHostname = cache(
  async (hostname: string): Promise<Tenant | null> => {
    const host = hostname.split(':')[0];
    if (!host) return null;

    const subdomain = extractSubdomain(host);

    try {
      const candidates = await db.tenant.findMany({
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

      return match ? toTenant(match) : null;
    } catch (error) {
      console.error('Error resolving tenant for hostname:', error);
      return null;
    }
  }
);

/**
 * Validate tenant is active and not suspended
 */
export function isTenantActive(tenant: Tenant): boolean {
  if (tenant.status === 'SUSPENDED' || tenant.status === 'CANCELLED') {
    return false;
  }

  // Check if trial has expired
  if (
    tenant.status === 'TRIAL' &&
    tenant.trialEndsAt &&
    tenant.trialEndsAt < new Date()
  ) {
    return false;
  }

  return true;
}

/**
 * Get default tenant (for backward compatibility)
 */
export async function getDefaultTenant(): Promise<Tenant | null> {
  return getTenantBySubdomain('default');
}
