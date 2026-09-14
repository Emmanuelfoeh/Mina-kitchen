import { Suspense } from 'react';
import { Metadata } from 'next';

import { PackageBrowser } from '@/components/packages/package-browser';
import { PackageSkeleton } from '@/components/packages/package-skeleton';
import { getCurrentVendor } from '@/lib/vendor-context';
import { generateVendorMetadata } from '@/lib/vendor-metadata';

/**
 * Meal packages, for whichever vendor this host resolves to.
 *
 * The heading and description here were one restaurant's — "authentic West
 * African cuisine… the rich flavors of Africa" — with SEO keywords naming
 * Toronto. A vendor selling something else got that anyway.
 */
export async function generateMetadata(): Promise<Metadata> {
  const vendor = await getCurrentVendor();

  return generateVendorMetadata(
    vendor ? `Meal packages · ${vendor.name}` : 'Meal packages',
    vendor
      ? `Order a week of meals from ${vendor.name} in one go, delivered on a schedule that suits you.`
      : undefined
  );
}

export default function PackagesPage() {
  return (
    <div className="bg-background min-h-screen">
      <div className="border-b">
        <div className="mx-auto max-w-[1440px] px-4 py-10 md:px-10 lg:py-14">
          <h1 className="text-4xl font-bold tracking-tight lg:text-5xl">
            Meal packages
          </h1>
          <p className="text-muted-foreground mt-3 max-w-2xl text-lg leading-relaxed text-pretty">
            Order a week of meals in one go, delivered on a schedule that suits
            you.
          </p>
        </div>
      </div>

      <div className="mx-auto max-w-[1440px] px-4 py-8 md:px-10">
        <Suspense fallback={<PackageSkeleton />}>
          <PackageBrowser />
        </Suspense>
      </div>
    </div>
  );
}
