import { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, Clock, MapPin, UtensilsCrossed } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { parseOpeningHours } from '@/lib/opening-hours';
import { getCurrentVendor } from '@/lib/vendor-context';
import { generateVendorMetadata } from '@/lib/vendor-metadata';
import type { VendorSettings } from '@/types';

/**
 * Who this restaurant is, in their own words.
 *
 * The page this replaces told one story to every storefront on the platform: a
 * chef's journey across oceans, "over 15 years of experience in both
 * traditional African…", a "15+ Years Experience" badge and a "40+" counter,
 * over a stock photograph. None of it was any given vendor's, and a vendor had
 * no way to change a word of it — there was no field to change.
 *
 * There is one now. `settings.story` is written on /admin/settings and is the
 * only prose here. A vendor who has written nothing gets a short, true page
 * built from what they have actually entered; they never get a biography that
 * belongs to someone else.
 */
export async function generateMetadata(): Promise<Metadata> {
  const vendor = await getCurrentVendor();

  return generateVendorMetadata(
    vendor ? `About ${vendor.name}` : 'About us',
    vendor?.description?.trim() || undefined
  );
}

export default async function AboutPage() {
  const vendor = await getCurrentVendor();
  const settings = (vendor?.settings ?? {}) as VendorSettings;

  const storeName = vendor?.name ?? 'This kitchen';
  const story = settings.story?.trim();
  const description = vendor?.description?.trim();
  const cuisines = (settings.servesCuisine ?? []).filter(Boolean);
  const address = settings.address;
  const week = parseOpeningHours(settings.openingHours);
  const openDays = week.filter(day => day.hours).length;

  // Paragraph breaks are the only formatting a plain textarea can express, so
  // they are the only formatting honoured here.
  const paragraphs = story
    ? story
        .split(/\n{2,}/)
        .map(part => part.trim())
        .filter(Boolean)
    : [];

  const facts = [
    cuisines.length > 0 && {
      icon: UtensilsCrossed,
      label: 'What we cook',
      value: cuisines.join(' · '),
    },
    address && {
      icon: MapPin,
      label: 'Where we are',
      value: [address.addressLocality, address.addressRegion]
        .filter(Boolean)
        .join(', '),
    },
    openDays > 0 && {
      icon: Clock,
      label: 'Open',
      value: openDays === 7 ? 'Every day' : `${openDays} days a week`,
    },
  ].filter(Boolean) as Array<{
    icon: typeof Clock;
    label: string;
    value: string;
  }>;

  return (
    <div className="bg-background min-h-screen">
      <div className="mx-auto max-w-4xl px-4 py-12 md:px-10 lg:py-20">
        <header className="flex flex-col gap-4">
          <span className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
            About
          </span>
          <h1 className="text-4xl font-bold tracking-tight text-balance lg:text-5xl">
            {storeName}
          </h1>
          {description && (
            <p className="text-muted-foreground text-lg leading-relaxed text-pretty">
              {description}
            </p>
          )}
        </header>

        {facts.length > 0 && (
          <dl className="mt-10 grid gap-4 sm:grid-cols-3">
            {facts.map(fact => {
              const Icon = fact.icon;
              return (
                <div
                  key={fact.label}
                  className="bg-card flex flex-col gap-2 rounded-xl border p-5 shadow-sm"
                >
                  <dt className="text-muted-foreground flex items-center gap-2 text-xs font-semibold tracking-wide uppercase">
                    <Icon className="text-brand size-3.5" aria-hidden="true" />
                    {fact.label}
                  </dt>
                  <dd className="font-semibold">{fact.value}</dd>
                </div>
              );
            })}
          </dl>
        )}

        {paragraphs.length > 0 && (
          <div className="mt-12 flex flex-col gap-5">
            {paragraphs.map((paragraph, index) => (
              <p
                key={index}
                className="text-base leading-relaxed text-pretty md:text-lg"
              >
                {paragraph}
              </p>
            ))}
          </div>
        )}

        {/* Nothing written yet: say so plainly rather than pad the page. */}
        {paragraphs.length === 0 && !description && (
          <p className="text-muted-foreground mt-12 text-base leading-relaxed">
            {storeName} hasn&apos;t written an introduction yet. The menu is the
            best place to start.
          </p>
        )}

        <div className="mt-12 flex flex-wrap gap-3 border-t pt-10">
          <Button asChild>
            <Link href="/menu">
              See the menu
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </Button>
          <Button variant="outline" asChild>
            <Link href="/contact">Get in touch</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
