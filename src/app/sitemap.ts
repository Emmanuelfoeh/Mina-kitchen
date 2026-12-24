import { MetadataRoute } from 'next';
import { forVendor } from '@/lib/db-scoped';
import { isLaunched } from '@/lib/launch';
import { orderableDishes } from '@/lib/menu-status';
import { getRequestBaseUrl } from '@/lib/vendor-metadata';
import { getCurrentVendorId } from '@/lib/vendor-context';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // Per-vendor: derive the base URL from the request host so each vendor's
  // sitemap references its own domain.
  const baseUrl = await getRequestBaseUrl();

  // Static pages
  const staticPages = [
    {
      url: baseUrl,
      lastModified: new Date(),
      changeFrequency: 'daily' as const,
      priority: 1,
    },
    {
      url: `${baseUrl}/menu`,
      lastModified: new Date(),
      changeFrequency: 'daily' as const,
      priority: 0.9,
    },
    ...(isLaunched('packages')
      ? [
          {
            url: `${baseUrl}/packages`,
            lastModified: new Date(),
            changeFrequency: 'weekly' as const,
            priority: 0.8,
          },
        ]
      : []),
    {
      url: `${baseUrl}/about`,
      lastModified: new Date(),
      changeFrequency: 'monthly' as const,
      priority: 0.7,
    },
    {
      url: `${baseUrl}/contact`,
      lastModified: new Date(),
      changeFrequency: 'monthly' as const,
      priority: 0.6,
    },
  ];

  try {
    const vendorId = await getCurrentVendorId();
    if (!vendorId) {
      return staticPages;
    }
    const db = forVendor(vendorId);

    // Query directly rather than fetching our own API over HTTP: the extra
    // hop can deadlock during build or ISR, when the server is not yet
    // accepting connections.
    const [menuItems, packages] = await Promise.all([
      db.menuItem.findMany({
        where: orderableDishes(),
        select: { slug: true, updatedAt: true },
      }),
      isLaunched('packages')
        ? db.package.findMany({
            // Package.slug is nullable; a null one would render as
            // /packages/null.
            where: { isActive: true, slug: { not: null } },
            select: { slug: true, updatedAt: true },
          })
        : [],
    ]);

    const menuItemPages: MetadataRoute.Sitemap = menuItems.map(item => ({
      url: `${baseUrl}/menu/items/${item.slug}`,
      lastModified: item.updatedAt,
      changeFrequency: 'weekly' as const,
      priority: 0.7,
    }));

    const packagePages: MetadataRoute.Sitemap = packages.map(pkg => ({
      url: `${baseUrl}/packages/${pkg.slug}`,
      lastModified: pkg.updatedAt,
      changeFrequency: 'weekly' as const,
      priority: 0.7,
    }));

    return [...staticPages, ...menuItemPages, ...packagePages];
  } catch (error) {
    console.error('Error generating sitemap:', error);
    // Return static pages only if the database is unreachable
    return staticPages;
  }
}
