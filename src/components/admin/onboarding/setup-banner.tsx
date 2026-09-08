'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';

/**
 * A nudge on the dashboard for a store that is not yet reachable.
 *
 * A vendor who signs up, closes the tab and comes back would otherwise land on
 * an empty dashboard with no sign that their storefront is still private, or
 * what would make it public. It renders nothing once the store is live, and
 * nothing at all for the many vendors that predate onboarding.
 */
export function SetupBanner() {
  const [pending, setPending] = useState(false);

  useEffect(() => {
    let cancelled = false;

    fetch('/api/admin/vendor/onboarding')
      .then(response => (response.ok ? response.json() : null))
      .then(body => {
        if (!cancelled && body?.data) setPending(!body.data.published);
      })
      // Staff have no `settings:write`, so this 403s for them. That is the
      // right answer, and not something to shout about on the dashboard.
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, []);

  if (!pending) return null;

  return (
    <div className="flex flex-col items-start justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4 sm:flex-row sm:items-center">
      <div>
        <p className="font-medium text-amber-900">
          Your storefront isn’t live yet
        </p>
        <p className="text-sm text-amber-800">
          Confirm your email and add a dish to open for orders.
        </p>
      </div>
      <Button asChild size="sm">
        <Link href="/admin/onboarding">Finish setup</Link>
      </Button>
    </div>
  );
}
