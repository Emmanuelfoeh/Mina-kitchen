import { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, Check, Clock, MapPin, Phone } from 'lucide-react';

import { PopularDishes } from '@/components/home/popular-dishes';
import { Button } from '@/components/ui/button';
import { forVendor } from '@/lib/db-scoped';
import { isLaunched } from '@/lib/launch';
import { hoursToday, parseOpeningHours } from '@/lib/opening-hours';
import { safeJsonParse } from '@/lib/query-params';
import { formatMoney } from '@/lib/money';
import { getCurrentVendor } from '@/lib/vendor-context';
import { generateVendorMetadata } from '@/lib/vendor-metadata';
import type { VendorSettings } from '@/types';

/**
 * The storefront home page, for whichever vendor this host resolves to.
 *
 * Everything below the hero used to be one restaurant's marketing page, shown
 * to every vendor's diners:
 *
 *  - **Three testimonials that were invented.** "Sarah M., Toronto ON —
 *    Finally found authentic Jollof in Toronto!", with a stock portrait and
 *    five stars, rendered on the storefront of every restaurant on the
 *    platform. Fabricated reviews attributed to named people are not a
 *    placeholder; in most of the markets this platform sells into they are
 *    also unlawful.
 *  - **Three meal packages with invented prices** — $85, $160, $280 — and a
 *    "Most Popular" flag on the middle one, linking to the real /packages
 *    page where none of them existed.
 *  - **"1k+ Happy Eaters"** above five stars, and per-vendor claims of "Halal
 *    Options" and "Fast Delivery" that no vendor had made.
 *  - **A newsletter form** that collected an email address and did nothing
 *    with it, under a promise of "exclusive discounts".
 *
 * What replaced them is the vendor's own data or nothing at all. Every section
 * here is omitted when the underlying record is empty, so a store that has not
 * finished setting itself up reads as unfinished rather than as somebody else.
 */
export async function generateMetadata(): Promise<Metadata> {
  return generateVendorMetadata();
}

export default async function Home() {
  const vendor = await getCurrentVendor();
  const settings = (vendor?.settings ?? {}) as VendorSettings;

  // The three cheapest active packages, actually belonging to this vendor.
  const packages =
    vendor && isLaunched('packages')
      ? await forVendor(vendor.id).package.findMany({
          where: { isActive: true },
          orderBy: { price: 'asc' },
          take: 3,
        })
      : [];

  const storeName = vendor?.name ?? 'Our kitchen';
  const headline = settings.headline?.trim() || `Fresh food from ${storeName}`;
  const tagline =
    settings.tagline?.trim() ||
    vendor?.description?.trim() ||
    'Order online and have it delivered to your door.';
  const heroImage = settings.heroImage?.trim();

  const today = hoursToday(settings.openingHours);
  const week = parseOpeningHours(settings.openingHours);
  const cuisines = (settings.servesCuisine ?? []).filter(Boolean).slice(0, 4);
  const address = settings.address;

  return (
    <div className="bg-background min-h-screen">
      {/* ---------------------------------------------------------------- Hero */}
      <section className="px-4 pt-10 pb-14 md:px-10 lg:px-20 lg:pt-16">
        <div className="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-2 lg:gap-16">
          <div className="flex flex-col gap-6">
            <span className="bg-brand-subtle text-brand w-fit rounded-full px-3 py-1 text-xs font-semibold tracking-wide uppercase">
              {storeName}
            </span>

            <h1 className="text-4xl leading-[1.05] font-bold tracking-tight text-balance lg:text-6xl">
              {headline}
            </h1>

            <p className="text-muted-foreground max-w-lg text-lg leading-relaxed text-pretty">
              {tagline}
            </p>

            <div className="flex flex-wrap gap-3 pt-1">
              <Button size="lg" asChild>
                <Link href="/menu">
                  Order now
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
              </Button>
              {packages.length > 0 && (
                <Button size="lg" variant="outline" asChild>
                  <Link href="/packages">View packages</Link>
                </Button>
              )}
            </div>

            {/* Only facts this vendor has actually entered. */}
            {(today || cuisines.length > 0 || settings.priceRange) && (
              <dl className="flex flex-wrap gap-x-8 gap-y-4 pt-4">
                {today && (
                  <div className="flex flex-col gap-1">
                    <dt className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
                      Open today
                    </dt>
                    <dd className="text-sm font-semibold">{today}</dd>
                  </div>
                )}
                {cuisines.length > 0 && (
                  <div className="flex flex-col gap-1">
                    <dt className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
                      Kitchen
                    </dt>
                    <dd className="text-sm font-semibold">
                      {cuisines.join(' · ')}
                    </dd>
                  </div>
                )}
                {settings.priceRange && (
                  <div className="flex flex-col gap-1">
                    <dt className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
                      Typical spend
                    </dt>
                    <dd className="text-sm font-semibold">
                      {settings.priceRange}
                    </dd>
                  </div>
                )}
              </dl>
            )}
          </div>

          <div className="bg-muted relative aspect-4/3 w-full overflow-hidden rounded-2xl border">
            {heroImage ? (
              // eslint-disable-next-line @next/next/no-img-element -- a vendor-supplied URL on an arbitrary host; the loader's allowlist cannot cover it
              <img
                src={heroImage}
                alt=""
                className="size-full object-cover"
                loading="eager"
              />
            ) : (
              <div className="text-muted-foreground flex size-full flex-col items-center justify-center gap-2 text-sm">
                <span>No hero image yet</span>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------- Popular dishes */}
      <PopularDishes />

      {/* ------------------------------------------------------------ Packages */}
      {packages.length > 0 && (
        <section className="bg-muted/40 border-y px-4 py-16 md:px-10 lg:px-20">
          <div className="mx-auto max-w-7xl">
            <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
              <div>
                <span className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
                  Order once, eat all week
                </span>
                <h2 className="mt-1.5 text-3xl font-bold tracking-tight">
                  Meal packages
                </h2>
              </div>
              <Link
                href="/packages"
                className="text-brand flex items-center gap-1.5 text-sm font-semibold hover:underline"
              >
                See all packages
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </div>

            <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              {packages.map(pkg => {
                const features = safeJsonParse<string[]>(pkg.features, []);

                return (
                  <div
                    key={pkg.id}
                    className="bg-card flex flex-col gap-5 rounded-xl border p-6 shadow-sm"
                  >
                    <div className="flex flex-col gap-1.5">
                      <h3 className="text-lg font-semibold tracking-tight">
                        {pkg.name}
                      </h3>
                      <p className="text-muted-foreground text-sm leading-relaxed">
                        {pkg.description}
                      </p>
                    </div>

                    <p className="tabular text-3xl font-semibold tracking-tight">
                      {formatMoney(Number(pkg.price), vendor?.currency)}
                    </p>

                    {features.length > 0 && (
                      <ul className="flex flex-col gap-2.5">
                        {features.slice(0, 5).map(feature => (
                          <li
                            key={feature}
                            className="flex items-start gap-2.5 text-sm"
                          >
                            <Check
                              className="text-success mt-0.5 size-4 shrink-0"
                              aria-hidden="true"
                            />
                            {feature}
                          </li>
                        ))}
                      </ul>
                    )}

                    <Button variant="outline" className="mt-auto" asChild>
                      <Link
                        href={pkg.slug ? `/packages/${pkg.slug}` : '/packages'}
                      >
                        Choose this package
                      </Link>
                    </Button>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* ------------------------------------------------------- Store details */}
      {(week.length > 0 || address || vendor?.businessPhone) && (
        <section className="px-4 py-16 md:px-10 lg:px-20">
          <div className="mx-auto grid max-w-7xl gap-8 md:grid-cols-3">
            {week.length > 0 && (
              <div className="bg-card rounded-xl border p-6 shadow-sm">
                <h3 className="mb-4 flex items-center gap-2.5 text-base font-semibold">
                  <Clock className="text-brand size-4" aria-hidden="true" />
                  Opening hours
                </h3>
                <dl className="flex flex-col gap-2">
                  {week.map(day => (
                    <div
                      key={day.label}
                      className="flex items-baseline justify-between gap-4 text-sm"
                    >
                      <dt
                        className={
                          day.isToday
                            ? 'font-semibold'
                            : 'text-muted-foreground'
                        }
                      >
                        {day.label}
                      </dt>
                      <dd
                        className={
                          day.isToday
                            ? 'font-semibold'
                            : 'text-muted-foreground'
                        }
                      >
                        {day.hours ?? 'Closed'}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}

            {address && (
              <div className="bg-card rounded-xl border p-6 shadow-sm">
                <h3 className="mb-4 flex items-center gap-2.5 text-base font-semibold">
                  <MapPin className="text-brand size-4" aria-hidden="true" />
                  Where we are
                </h3>
                <address className="text-muted-foreground text-sm leading-relaxed not-italic">
                  {address.streetAddress}
                  <br />
                  {address.addressLocality}
                  {address.addressRegion ? `, ${address.addressRegion}` : ''}
                  <br />
                  {address.postalCode}
                </address>
              </div>
            )}

            {(vendor?.businessPhone || vendor?.businessEmail) && (
              <div className="bg-card rounded-xl border p-6 shadow-sm">
                <h3 className="mb-4 flex items-center gap-2.5 text-base font-semibold">
                  <Phone className="text-brand size-4" aria-hidden="true" />
                  Get in touch
                </h3>
                <div className="flex flex-col gap-2 text-sm">
                  {vendor.businessPhone && (
                    <a
                      href={`tel:${vendor.businessPhone}`}
                      className="hover:text-brand"
                    >
                      {vendor.businessPhone}
                    </a>
                  )}
                  {vendor.businessEmail && (
                    <a
                      href={`mailto:${vendor.businessEmail}`}
                      className="hover:text-brand break-all"
                    >
                      {vendor.businessEmail}
                    </a>
                  )}
                </div>
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
