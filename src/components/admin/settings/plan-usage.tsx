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

export function PlanUsage() {
  const [data, setData] = useState<Usage | null>(null);
  const [denied, setDenied] = useState(false);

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

  const anyExhausted = data.exhausted.length > 0;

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
        {ORDER.map(resource => {
          const used = data.usage[resource] ?? 0;
          const limit = data.limits[resource];
          const unlimited = limit === null;
          const full = !unlimited && used >= limit;
          // Anything over 80% is worth flagging before it bites.
          const near = !unlimited && !full && used / limit >= 0.8;
          const percent = unlimited
            ? 0
            : Math.min(100, Math.round((used / Math.max(limit, 1)) * 100));

          return (
            <div key={resource} className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-4 text-sm">
                <span className="font-medium text-gray-900 capitalize">
                  {data.labels[resource]}
                </span>
                <span
                  className={
                    full
                      ? 'text-red-600'
                      : near
                        ? 'text-amber-700'
                        : 'text-gray-600'
                  }
                >
                  {used}
                  {unlimited ? ' — no limit' : ` of ${limit}`}
                </span>
              </div>
              {!unlimited && (
                <div
                  className="h-1.5 w-full overflow-hidden rounded-full bg-gray-100"
                  role="progressbar"
                  aria-valuenow={used}
                  aria-valuemin={0}
                  aria-valuemax={limit}
                  aria-label={`${data.labels[resource]} used`}
                >
                  <div
                    className={
                      full
                        ? 'h-full bg-red-500'
                        : near
                          ? 'h-full bg-amber-500'
                          : 'h-full bg-gray-400'
                    }
                    style={{ width: `${percent}%` }}
                  />
                </div>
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
