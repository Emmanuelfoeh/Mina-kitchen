'use client';

import { useMemo, useState } from 'react';

import { useAdminDashboardStats } from '@/hooks/queries/use-admin-queries';
import { cn } from '@/lib/utils';
import type { DashboardRange } from '@/types';

/**
 * Revenue over time.
 *
 * Three things were wrong with what this replaces, and two of them were
 * matters of truth rather than taste.
 *
 * **It invented data.** When a vendor had no revenue the component fell back
 * to `[25, 60, 50, 35, 60, 40, 55]` and drew a healthy-looking curve. A
 * restaurant that opened yesterday saw a week of business it had not done.
 * There is now an empty state, which is the honest answer and also the more
 * useful one.
 *
 * **The timeframe control did nothing.** Week, Month and Year set React state
 * that styled the selected tab; the query took no range, so all three showed
 * the same seven days. It reaches the server now.
 *
 * **It was the wrong figure.** Seven discrete days compared by size is a bar
 * chart: a smoothed bezier through seven points implies a continuous quantity
 * moving between them, and invites reading a slope that means nothing. The
 * line also had no axis and no values, so a peak could not be told from a
 * trough in any absolute sense.
 *
 * The bars are a fixed neutral ink, deliberately not the vendor's colour. A
 * chart that repaints per vendor makes "was this week good" a different
 * question on every storefront, and a red-branded restaurant would read as
 * permanently in the red.
 */

const RANGES: Array<{ key: DashboardRange; label: string }> = [
  { key: 'week', label: 'Week' },
  { key: 'month', label: 'Month' },
  { key: 'year', label: 'Year' },
];

/** Round a maximum up to something a person would choose for an axis. */
function niceCeiling(value: number): number {
  if (value <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  return Math.ceil(value / magnitude) * magnitude;
}

function compact(value: number): string {
  return new Intl.NumberFormat(undefined, {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(value);
}

export function RevenueChart() {
  const [range, setRange] = useState<DashboardRange>('week');
  const { data, isLoading } = useAdminDashboardStats(range);

  const points = useMemo(() => {
    const rows = data?.dailyRevenue ?? [];

    return rows.map(row => {
      const date = new Date(row.date);
      return {
        key: row.date,
        label:
          range === 'year'
            ? date.toLocaleDateString(undefined, { month: 'short' })
            : date.toLocaleDateString(undefined, {
                weekday: range === 'week' ? 'short' : undefined,
                day: range === 'week' ? undefined : 'numeric',
                month: range === 'week' ? undefined : 'short',
              }),
        revenue: row.revenue,
        orders: row.orders,
        date,
      };
    });
  }, [data, range]);

  const ceiling = niceCeiling(Math.max(...points.map(p => p.revenue), 0));
  const total = points.reduce((sum, p) => sum + p.revenue, 0);

  const header = (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div>
        <h3 className="text-base font-semibold tracking-tight">Revenue</h3>
        <p className="text-muted-foreground mt-0.5 text-sm">
          Paid orders, excluding cancellations
        </p>
      </div>
      <div
        className="bg-muted flex rounded-lg p-1"
        role="group"
        aria-label="Timeframe"
      >
        {RANGES.map(option => (
          <button
            key={option.key}
            type="button"
            onClick={() => setRange(option.key)}
            aria-pressed={range === option.key}
            className={cn(
              'rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
              range === option.key
                ? 'bg-background text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );

  if (isLoading) {
    return (
      <div className="bg-card rounded-xl border p-6 shadow-sm">
        {header}
        <div className="bg-muted h-60 animate-pulse rounded-lg" />
      </div>
    );
  }

  if (points.length === 0) {
    return (
      <div className="bg-card rounded-xl border p-6 shadow-sm">
        {header}
        <div className="border-border flex h-60 flex-col items-center justify-center gap-2 rounded-lg border border-dashed px-6 text-center">
          <p className="text-sm font-medium">No paid orders in this period</p>
          <p className="text-muted-foreground max-w-xs text-sm">
            Revenue appears here once an order is confirmed. Nothing is
            estimated.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-card rounded-xl border p-6 shadow-sm">
      {header}

      <div className="mb-5 flex items-baseline gap-2">
        <span className="tabular text-2xl font-semibold tracking-tight">
          {new Intl.NumberFormat(undefined, {
            maximumFractionDigits: 0,
          }).format(total)}
        </span>
        <span className="text-muted-foreground text-sm">
          across {points.reduce((sum, p) => sum + p.orders, 0)} orders
        </span>
      </div>

      <div className="flex h-52 gap-3">
        {/* Axis. A bar chart without one cannot be read in absolute terms. */}
        <div className="text-muted-foreground flex w-12 shrink-0 flex-col justify-between pb-5 text-right text-[10.5px]">
          <span className="tabular">{compact(ceiling)}</span>
          <span className="tabular">{compact(ceiling / 2)}</span>
          <span className="tabular">0</span>
        </div>

        <div className="relative min-w-0 flex-1">
          <div
            aria-hidden="true"
            className="absolute inset-x-0 top-0 bottom-5 flex flex-col justify-between"
          >
            <div className="border-border border-t" />
            <div className="border-border border-t" />
            <div className="border-border border-t" />
          </div>

          <div className="absolute inset-0 flex items-end gap-[2px]">
            {points.map(point => (
              <div
                key={point.key}
                className="group flex h-full flex-1 flex-col justify-end gap-1.5"
                title={`${point.label}: ${new Intl.NumberFormat(undefined, {
                  maximumFractionDigits: 0,
                }).format(point.revenue)} from ${point.orders} ${
                  point.orders === 1 ? 'order' : 'orders'
                }`}
              >
                <div
                  className="bg-chart-1 group-hover:bg-foreground min-h-[2px] w-full rounded-t transition-colors"
                  style={{
                    height: `${Math.max((point.revenue / ceiling) * 100, 0.5)}%`,
                  }}
                />
                <span className="text-muted-foreground h-3.5 truncate text-center text-[10.5px]">
                  {point.label}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
