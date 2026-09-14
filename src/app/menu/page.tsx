import { Suspense } from 'react';
import { Metadata } from 'next';

import { MenuBrowser } from '@/components/menu/menu-browser';
import { MenuSkeleton } from '@/components/menu/menu-skeleton';
import { getCurrentVendor } from '@/lib/vendor-context';
import { generateVendorMetadata } from '@/lib/vendor-metadata';

/**
 * The menu, for whichever vendor this host resolves to.
 *
 * The header here used to read "NEW SEASON MENU · Taste the Soul of Africa —
 * From smokey Jollof to tender Suya…" over a stock photograph, with SEO
 * keywords naming one restaurant and one city. Every vendor on the platform
 * served that, including the ones cooking something else entirely, and
 * including the ones with no seasonal menu to announce.
 */
export async function generateMetadata(): Promise<Metadata> {
  const vendor = await getCurrentVendor();

  return generateVendorMetadata(
    vendor ? `Menu · ${vendor.name}` : 'Menu',
    vendor
      ? `Browse the full menu at ${vendor.name} and order online for delivery or pickup.`
      : undefined
  );
}

export default async function MenuPage() {
  const vendor = await getCurrentVendor();

  return (
    <div className="bg-background min-h-screen">
      <div className="border-b">
        <div className="mx-auto max-w-[1440px] px-4 py-10 md:px-10 lg:py-14">
          <h1 className="text-4xl font-bold tracking-tight lg:text-5xl">
            Menu
          </h1>
          {vendor?.description && (
            <p className="text-muted-foreground mt-3 max-w-2xl text-lg leading-relaxed text-pretty">
              {vendor.description}
            </p>
          )}
        </div>
      </div>

      <div className="mx-auto max-w-[1440px] px-4 py-8 md:px-10">
        <Suspense fallback={<MenuSkeleton />}>
          <MenuBrowser />
        </Suspense>
      </div>
    </div>
  );
}
