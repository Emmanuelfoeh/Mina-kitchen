import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { getTenantFromHostname } from '@/lib/tenant';

/**
 * Derive the absolute base URL for the current request from the host headers
 * set by middleware. This is what makes per-tenant canonical/sitemap/robots
 * URLs correct instead of all pointing at a single hardcoded domain.
 */
export async function getRequestBaseUrl(): Promise<string> {
  const headersList = await headers();
  const rawHost =
    headersList.get('x-tenant-hostname') || headersList.get('host') || '';

  const fallback = process.env.NEXT_PUBLIC_SITE_URL || 'https://minakitchen.ca';
  if (!rawHost) return fallback;

  const host = rawHost.split(':')[0];
  const isLocal = host === 'localhost' || host === '127.0.0.1';

  if (isLocal) {
    return `http://${rawHost}`;
  }

  // The Host header is client-controlled. Echoing it into canonical, OG and
  // sitemap URLs let anyone who could reach the origin with a forged Host make
  // our pages advertise their domain as canonical. Resolve the tenant and
  // rebuild the URL from what we stored, so only a host we recognise is used.
  const tenant = await getTenantFromHostname(host);
  if (!tenant) return fallback;

  if (tenant.customDomain && tenant.customDomain === host) {
    return `https://${tenant.customDomain}`;
  }

  const rootDomain = rootDomainFor(host);
  return rootDomain
    ? `https://${tenant.subdomain}.${rootDomain}`
    : `https://${host}`;
}

/**
 * The registrable part of a host — `minakitchen.ca` from
 * `jollofhub.minakitchen.ca`. Returns null when the host has no subdomain.
 */
function rootDomainFor(host: string): string | null {
  const parts = host.split('.');
  return parts.length > 2 ? parts.slice(1).join('.') : null;
}

/**
 * Generate tenant-specific metadata for SEO
 */
export async function generateTenantMetadata(
  customTitle?: string,
  customDescription?: string
): Promise<Metadata> {
  const headersList = await headers();
  const hostname = headersList.get('host') || '';

  const tenant = await getTenantFromHostname(hostname);

  const title = customTitle || tenant?.name || 'Mina Kitchen';
  const description =
    customDescription ||
    `Order delicious food from ${tenant?.name || 'Mina Kitchen'}. Fresh ingredients, authentic flavors, delivered to your door.`;

  return {
    title,
    description,
    keywords: [
      'food delivery',
      'restaurant',
      'online ordering',
      tenant?.name || 'Mina Kitchen',
    ],
    openGraph: {
      title,
      description,
      type: 'website',
      images: tenant?.logo
        ? [{ url: tenant.logo, width: 1200, height: 630 }]
        : [],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: tenant?.logo ? [tenant.logo] : [],
    },
    icons: {
      icon: '/favicon.ico',
      shortcut: '/favicon.ico',
      apple: '/apple-touch-icon.png',
    },
  };
}

/**
 * Get tenant-specific theme colors
 */
export async function getTenantThemeColor(): Promise<string> {
  const headersList = await headers();
  const hostname = headersList.get('host') || '';

  const tenant = await getTenantFromHostname(hostname);
  return tenant?.primaryColor || '#ef4444';
}
