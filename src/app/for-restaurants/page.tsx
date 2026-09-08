import type { Metadata } from 'next';
import Link from 'next/link';
import { Check } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { PLANS } from '@/lib/plans';

export const metadata: Metadata = {
  title: 'Run your restaurant online',
  description:
    'Take orders from your own storefront, on your own domain. Menu, orders, staff and customers in one place. Free to start.',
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

const STEPS = [
  {
    title: 'Claim your address',
    body: 'Pick a name and you get a storefront at yourstore.minakitchen.ca straight away. Bring your own domain whenever you are ready.',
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

const INCLUDED = [
  'Your own branded storefront',
  'A live order queue for the kitchen',
  'Menu, packages and availability',
  'Staff accounts with their own sign-in',
  'Your customers and their order history',
  'Your own domain, once you have one',
];

export default function ForRestaurantsPage() {
  return (
    <main className="bg-white">
      <section className="mx-auto max-w-5xl px-6 py-16 lg:py-24">
        <p className="text-sm font-semibold tracking-wide text-[#f2330d] uppercase">
          For restaurants
        </p>
        <h1 className="mt-3 max-w-3xl text-4xl font-extrabold tracking-tight text-[#1c100d] lg:text-5xl">
          Your kitchen, your storefront, your customers.
        </h1>
        <p className="mt-4 max-w-2xl text-lg text-[#5c4a45]">
          Take orders online under your own name and your own domain — not a
          listing on somebody else&apos;s marketplace. No commission on what you
          sell.
        </p>

        <div className="mt-8 flex flex-wrap gap-3">
          <Button
            asChild
            className="h-12 rounded-lg bg-[#f2330d] px-6 text-base font-bold text-white hover:bg-[#d12b0a]"
          >
            <Link href="/signup">Start free</Link>
          </Button>
          <Button
            asChild
            variant="outline"
            className="h-12 rounded-lg px-6 text-base font-bold"
          >
            <Link href="/admin/login">I already have a store</Link>
          </Button>
        </div>
        <p className="mt-3 text-sm text-[#5c4a45]">
          Free trial. No card needed to start.
        </p>
      </section>

      <section className="border-y border-gray-100 bg-[#fcf9f8] py-16">
        <div className="mx-auto max-w-5xl px-6">
          <h2 className="text-2xl font-bold text-[#1c100d]">
            Live in an afternoon
          </h2>
          <ol className="mt-8 grid gap-8 md:grid-cols-3">
            {STEPS.map((step, index) => (
              <li key={step.title}>
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#f2330d] text-sm font-bold text-white">
                  {index + 1}
                </span>
                <h3 className="mt-3 font-bold text-[#1c100d]">{step.title}</h3>
                <p className="mt-1 text-sm text-[#5c4a45]">{step.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-6 py-16">
        <div className="grid gap-12 md:grid-cols-2">
          <div>
            <h2 className="text-2xl font-bold text-[#1c100d]">What you get</h2>
            <ul className="mt-6 space-y-3">
              {INCLUDED.map(item => (
                <li key={item} className="flex items-start gap-3">
                  <Check className="mt-0.5 h-5 w-5 flex-none text-[#f2330d]" />
                  <span className="text-[#5c4a45]">{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h2 className="text-2xl font-bold text-[#1c100d]">Plans</h2>
            <p className="mt-2 text-sm text-[#5c4a45]">
              Start free, move up when your menu outgrows it. You are charged a
              flat subscription — never a cut of your orders.
            </p>
            <ul className="mt-6 space-y-3">
              {(['STARTER', 'PROFESSIONAL', 'ENTERPRISE'] as const).map(key => {
                const plan = PLANS[key];
                return (
                  <li
                    key={key}
                    className="rounded-lg border border-gray-200 p-4"
                  >
                    <p className="font-bold text-[#1c100d]">{plan.label}</p>
                    <p className="mt-1 text-sm text-[#5c4a45]">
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

        <div className="mt-16 rounded-2xl bg-[#1c100d] px-8 py-12 text-center">
          <h2 className="text-2xl font-bold text-white">
            Ready to take your first order?
          </h2>
          <Button
            asChild
            className="mt-6 h-12 rounded-lg bg-[#f2330d] px-8 text-base font-bold text-white hover:bg-[#d12b0a]"
          >
            <Link href="/signup">Create your store</Link>
          </Button>
        </div>
      </section>
    </main>
  );
}
