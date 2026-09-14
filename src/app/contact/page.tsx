import { Metadata } from 'next';
import { Clock, Mail, MapPin, Phone } from 'lucide-react';

import { ContactForm } from '@/components/contact/contact-form';
import { parseOpeningHours } from '@/lib/opening-hours';
import { getCurrentVendor } from '@/lib/vendor-context';
import { generateVendorMetadata } from '@/lib/vendor-metadata';
import type { VendorSettings } from '@/types';

/**
 * How to reach this restaurant.
 *
 * What this replaces told every vendor's customers to call **+1 (555)
 * 123-4567** and email **hello@chefskitchen.ca** — a placeholder number and a
 * third brand name that appears nowhere else in the product — and said the
 * store served "within 50km of downtown Toronto". A diner who acted on any of
 * it reached nobody.
 *
 * The form was the worst of it. It carried the promise "we'll get back to you
 * within 24 hours" above a `<form>` with no `onSubmit`, no `action` and no
 * state: pressing Send navigated the page and discarded the message. All the
 * while `POST /api/contact` existed, stored an `Inquiry` against the vendor,
 * had tests, and had a working `ContactForm` component written against it that
 * no page ever mounted. That component is now mounted.
 *
 * Every block below is omitted when the vendor has not supplied the underlying
 * value, so an unfinished store shows less rather than showing fiction.
 */
export async function generateMetadata(): Promise<Metadata> {
  const vendor = await getCurrentVendor();

  return generateVendorMetadata(
    vendor ? `Contact ${vendor.name}` : 'Contact us',
    vendor
      ? `Get in touch with ${vendor.name} about an order, catering or anything else.`
      : undefined
  );
}

export default async function ContactPage() {
  const vendor = await getCurrentVendor();
  const settings = (vendor?.settings ?? {}) as VendorSettings;

  const week = parseOpeningHours(settings.openingHours);
  const address = settings.address;
  const socials = (settings.socialLinks ?? []).filter(
    link => typeof link === 'string' && /^https?:\/\//.test(link)
  );

  const hasDetails =
    vendor?.businessPhone ||
    vendor?.businessEmail ||
    address ||
    week.length > 0 ||
    socials.length > 0;

  return (
    <div className="bg-background min-h-screen">
      <div className="mx-auto max-w-7xl px-4 py-12 md:px-10 lg:py-16">
        <header className="mb-10 flex max-w-2xl flex-col gap-3">
          <span className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
            Contact
          </span>
          <h1 className="text-4xl font-bold tracking-tight lg:text-5xl">
            Get in touch
          </h1>
          {vendor?.description && (
            <p className="text-muted-foreground text-lg leading-relaxed text-pretty">
              {vendor.description}
            </p>
          )}
        </header>

        <div className="grid gap-8 lg:grid-cols-12">
          {hasDetails && (
            <div className="flex flex-col gap-6 lg:col-span-5">
              <div className="bg-card rounded-xl border p-6 shadow-sm md:p-8">
                <h2 className="mb-6 text-lg font-semibold tracking-tight">
                  {vendor?.name ?? 'Our details'}
                </h2>

                <div className="flex flex-col gap-5">
                  {vendor?.businessPhone && (
                    <div className="flex items-start gap-4">
                      <span className="bg-brand-subtle text-brand flex size-10 shrink-0 items-center justify-center rounded-xl">
                        <Phone className="size-4.5" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-muted-foreground mb-0.5 text-xs font-semibold tracking-wide uppercase">
                          Phone
                        </p>
                        <a
                          href={`tel:${vendor.businessPhone}`}
                          className="hover:text-brand font-semibold"
                        >
                          {vendor.businessPhone}
                        </a>
                      </div>
                    </div>
                  )}

                  {vendor?.businessEmail && (
                    <div className="flex items-start gap-4">
                      <span className="bg-brand-subtle text-brand flex size-10 shrink-0 items-center justify-center rounded-xl">
                        <Mail className="size-4.5" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-muted-foreground mb-0.5 text-xs font-semibold tracking-wide uppercase">
                          Email
                        </p>
                        <a
                          href={`mailto:${vendor.businessEmail}`}
                          className="hover:text-brand font-semibold break-all"
                        >
                          {vendor.businessEmail}
                        </a>
                      </div>
                    </div>
                  )}

                  {address && (
                    <div className="flex items-start gap-4">
                      <span className="bg-brand-subtle text-brand flex size-10 shrink-0 items-center justify-center rounded-xl">
                        <MapPin className="size-4.5" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-muted-foreground mb-0.5 text-xs font-semibold tracking-wide uppercase">
                          Address
                        </p>
                        <address className="leading-relaxed font-semibold not-italic">
                          {address.streetAddress}
                          <br />
                          {address.addressLocality}
                          {address.addressRegion
                            ? `, ${address.addressRegion}`
                            : ''}{' '}
                          {address.postalCode}
                        </address>
                      </div>
                    </div>
                  )}
                </div>

                {socials.length > 0 && (
                  <div className="mt-7 border-t pt-6">
                    <p className="text-muted-foreground mb-3 text-sm">
                      Find us elsewhere
                    </p>
                    <ul className="flex flex-wrap gap-2">
                      {socials.map(link => (
                        <li key={link}>
                          <a
                            href={link}
                            rel="noopener noreferrer"
                            target="_blank"
                            className="bg-muted hover:bg-brand-subtle hover:text-brand inline-flex items-center rounded-lg px-3 py-2 text-sm font-medium break-all transition-colors"
                          >
                            {new URL(link).hostname.replace(/^www\./, '')}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {week.length > 0 && (
                <div className="bg-card rounded-xl border p-6 shadow-sm md:p-8">
                  <h2 className="mb-5 flex items-center gap-2.5 text-lg font-semibold tracking-tight">
                    <Clock className="text-brand size-4.5" aria-hidden="true" />
                    Opening hours
                  </h2>
                  <dl className="flex flex-col gap-2.5">
                    {week.map(day => (
                      <div
                        key={day.label}
                        className={
                          day.isToday
                            ? 'bg-brand-subtle -mx-2 flex items-baseline justify-between gap-4 rounded-lg px-2 py-1.5 text-sm font-semibold'
                            : 'flex items-baseline justify-between gap-4 px-0 py-1.5 text-sm'
                        }
                      >
                        <dt
                          className={
                            day.isToday ? 'text-brand' : 'text-muted-foreground'
                          }
                        >
                          {day.label}
                        </dt>
                        <dd className={day.isToday ? 'text-brand' : undefined}>
                          {day.hours ?? 'Closed'}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}
            </div>
          )}

          <div className={hasDetails ? 'lg:col-span-7' : 'lg:col-span-8'}>
            <ContactForm />
          </div>
        </div>
      </div>
    </div>
  );
}
