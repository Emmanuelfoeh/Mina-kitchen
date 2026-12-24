import type { Metadata } from 'next';
import Link from 'next/link';
import { Check } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { isLaunched } from '@/lib/launch';
import { PLANS } from '@/lib/plans';

export const metadata: Metadata = {
  title: 'Run your restaurant online',
  description:
    'Take orders from your own storefront, at your own web address. Menu, orders, staff and customers in one place. Free to start.',
};

/**
 * The platform's pitch to a restaurant.
 *
 * The product has been a multi-vendor platform for some time, and had no page
 * anywhere saying so — `/signup` existed and nothing linked to it, so the only
 * way to become a vendor was to know the URL. This is the front door.
 *
 * Prices are deliberately absent: they live in the billing provider, and a
 * number typed here would be the one that is wrong when it changes. What this
 * page sells is the shape of the offer; checkout quotes the real figure.
 */

const steps = () => [
  {
    title: 'Claim your address',
    body: `Pick a name and you get a storefront at yourstore.minakitchen.ca straight away.${
      isLaunched('customDomains')
        ? ' Bring your own domain whenever you are ready.'
        : ''
    }`,
  },
  {
    title: 'Add your menu',
    body: 'Dishes, options, prices and photos. Mark something sold out from your phone mid-service.',
  },
  {
    title: 'Start taking orders',
    body: 'Your storefront goes live the moment your first dish is on the menu. Orders land in a queue your whole team can work from.',
  },
];

const included = () => [
  'Your own branded storefront',
  'A live order queue for the kitchen',
  isLaunched('packages')
    ? 'Menu, packages and availability'
    : 'Menu and availability',
  'Staff accounts with their own sign-in',
  'Your customers and their order history',
  ...(isLaunched('customDomains')
    ? ['Your own domain, once you have one']
    : []),
];

export default function ForRestaurantsPage() {
  return (
    <main className="bg-background">
      <section className="mx-auto max-w-5xl px-6 py-16 lg:py-24">
        <p className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
          For restaurants
        </p>
        <h1 className="text-foreground mt-3 max-w-3xl text-4xl font-extrabold tracking-tight lg:text-5xl">
          Your kitchen, your storefront, your customers.
        </h1>
        <p className="text-muted-foreground mt-4 max-w-2xl text-lg">
          Take orders online under your own name, at your own address — not a
          listing on somebody else&apos;s marketplace. No commission on what you
          sell.
        </p>

        <div className="mt-8 flex flex-wrap gap-3">
          <Button
            asChild
            className="h-12 rounded-lg px-6 text-base font-semibold"
          >
            <Link href="/signup">Start free</Link>
          </Button>
        </div>
        <p className="text-muted-foreground mt-3 text-sm">
          Free trial. No card needed to start.
        </p>
        {/* Sign-in is deliberately not offered here. Auth is vendor-bound: a
            session minted on the platform's host is refused on a restaurant's,
            so a login form here could only ever fail — and on the marketing
            host `/admin/login` is not served at all. Owners sign in at their
            own address. */}
        <p className="text-muted-foreground mt-2 text-sm">
          Already running a store? Sign in at your own address —{' '}
          <span className="text-foreground font-medium">
            yourstore.minakitchen.ca/admin
          </span>
          .
        </p>
      </section>

      <section className="border-border bg-muted/40 border-y py-16">
        <div className="mx-auto max-w-5xl px-6">
          <h2 className="text-foreground text-2xl font-bold">
            Live in an afternoon
          </h2>
          <ol className="mt-8 grid gap-8 md:grid-cols-3">
            {steps().map((step, index) => (
              <li key={step.title}>
                <span className="bg-foreground text-background flex h-8 w-8 items-center justify-center rounded-full text-sm font-semibold">
                  {index + 1}
                </span>
                <h3 className="text-foreground mt-3 font-bold">{step.title}</h3>
                <p className="text-muted-foreground mt-1 text-sm">
                  {step.body}
                </p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-6 py-16">
        <div className="grid gap-12 md:grid-cols-2">
          <div>
            <h2 className="text-foreground text-2xl font-bold">What you get</h2>
            <ul className="mt-6 space-y-3">
              {included().map(item => (
                <li key={item} className="flex items-start gap-3">
                  <Check
                    className="text-success mt-0.5 size-5 flex-none"
                    aria-hidden="true"
                  />
                  <span className="text-muted-foreground">{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h2 className="text-foreground text-2xl font-bold">Plans</h2>
            <p className="text-muted-foreground mt-2 text-sm">
              Start free, move up when your menu outgrows it. You are charged a
              flat subscription — never a cut of your orders.
            </p>
            <ul className="mt-6 space-y-3">
              {(['STARTER', 'PROFESSIONAL', 'ENTERPRISE'] as const).map(key => {
                const plan = PLANS[key];
                return (
                  <li key={key} className="border-border rounded-lg border p-4">
                    <p className="text-foreground font-bold">{plan.label}</p>
                    <p className="text-muted-foreground mt-1 text-sm">
                      {plan.limits.menuItems === null
                        ? 'Unlimited menu items'
                        : `Up to ${plan.limits.menuItems} menu items`}
                      {' · '}
                      {plan.limits.staff === null
                        ? 'unlimited staff'
                        : `${plan.limits.staff} staff`}
                    </p>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>

        <div className="bg-foreground mt-16 rounded-2xl px-8 py-12 text-center">
          <h2 className="text-2xl font-bold text-white">
            Ready to take your first order?
          </h2>
          <Button
            asChild
            className="mt-6 h-12 rounded-lg px-8 text-base font-semibold"
          >
            <Link href="/signup">Create your store</Link>
          </Button>
        </div>
      </section>
    </main>
  );
}
