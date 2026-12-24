'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { useLaunched } from '@/components/providers/launch-provider';
import { Skeleton } from '@/components/ui/skeleton';
import type { CountedResource, PlanLimits } from '@/lib/plans';

/**
 * What the vendor is using, against what they are allowed.
 *
 * Shown because a limit that only announces itself at the moment of refusal is
 * a bad limit: someone building a menu should be able to see they are near the
 * end of it, not discover it on the fiftieth dish.
 */

interface Usage {
  plan: string;
  planLabel: string;
  limits: PlanLimits;
  usage: Record<CountedResource, number>;
  exhausted: CountedResource[];
  labels: Record<CountedResource, string>;
  upgrade: { plan: string; label: string; limits: PlanLimits } | null;
}

const ORDER: CountedResource[] = [
  'menuItems',
  'packages',
  'staff',
  'ordersPerMonth',
];

/** How close to the cap a figure is. Named once so the classes below stay flat. */
type Tone = 'ok' | 'near' | 'full';

function toneFor(used: number, limit: number | null): Tone {
  if (limit === null) return 'ok';
  if (used >= limit) return 'full';
  // Worth flagging before it bites, not at the moment of refusal.
  return used / limit >= 0.8 ? 'near' : 'ok';
}

const TEXT_TONE: Record<Tone, string> = {
  ok: 'text-gray-600',
  near: 'text-amber-700',
  full: 'text-red-600',
};

// `<progress>` is styled through vendor pseudo-elements: the track on the
// element itself in Firefox, on ::-webkit-progress-bar elsewhere — and WebKit
// ignores that pseudo-element entirely unless the default appearance is reset,
// which is what `appearance-none` on the element below is for.
const BAR_TONE: Record<Tone, string> = {
  ok: '[&::-webkit-progress-bar]:bg-gray-100 [&::-webkit-progress-value]:bg-gray-400 [&::-moz-progress-bar]:bg-gray-400 bg-gray-100',
  near: '[&::-webkit-progress-bar]:bg-amber-100 [&::-webkit-progress-value]:bg-amber-500 [&::-moz-progress-bar]:bg-amber-500 bg-amber-100',
  full: '[&::-webkit-progress-bar]:bg-red-100 [&::-webkit-progress-value]:bg-red-500 [&::-moz-progress-bar]:bg-red-500 bg-red-100',
};

export function PlanUsage() {
  const [data, setData] = useState<Usage | null>(null);
  const [denied, setDenied] = useState(false);
  const packages = useLaunched('packages');

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const response = await fetch('/api/admin/vendor/usage');
        if (cancelled) return;

        // Staff have no `billing:manage`. Not an error worth shouting about —
        // this card simply is not theirs.
        if (response.status === 403) {
          setDenied(true);
          return;
        }

        const body = await response.json();
        if (!response.ok) {
          toast.error(body.error ?? 'Could not load your usage');
          return;
        }
        setData(body.data);
      } catch {
        if (!cancelled) toast.error('Could not load your usage');
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, []);

  if (denied) return null;
  if (!data) return <Skeleton className="h-64 w-full" />;

  const shown = ORDER.filter(resource => resource !== 'packages' || packages);
  const anyExhausted = shown.some(resource =>
    data.exhausted.includes(resource)
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>Plan &amp; usage</CardTitle>
        <CardDescription>
          You’re on the <strong>{data.planLabel}</strong> plan.
          {anyExhausted && data.upgrade
            ? ` ${data.upgrade.label} raises the limits you’ve reached.`
            : ''}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {shown.map(resource => {
          const used = data.usage[resource] ?? 0;
          const limit = data.limits[resource];
          const tone = toneFor(used, limit);

          return (
            <div key={resource} className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-4 text-sm">
                <span className="font-medium text-gray-900 capitalize">
                  {data.labels[resource]}
                </span>
                <span className={TEXT_TONE[tone]}>
                  {used}
                  {limit === null ? ' — no limit' : ` of ${limit}`}
                </span>
              </div>
              {limit !== null && (
                // A real <progress> rather than a div wearing an ARIA hat:
                // screen readers and assistive tech handle the native element
                // properly without us restating its semantics by hand.
                <progress
                  className={`h-1.5 w-full appearance-none overflow-hidden rounded-full ${BAR_TONE[tone]}`}
                  value={Math.min(used, limit)}
                  max={limit}
                  aria-label={`${data.labels[resource]} used`}
                >
                  {used} of {limit}
                </progress>
              )}
            </div>
          );
        })}

        {anyExhausted && (
          <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            You’ve reached your limit for{' '}
            {data.exhausted.map(r => data.labels[r]).join(', ')}.
            {data.upgrade
              ? ` Moving to ${data.upgrade.label} would give you more room — contact support to change plan.`
              : ' Contact support to raise it.'}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
