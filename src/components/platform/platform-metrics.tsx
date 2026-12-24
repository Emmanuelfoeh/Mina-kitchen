'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { useLaunched } from '@/components/providers/launch-provider';
import { Skeleton } from '@/components/ui/skeleton';

/**
 * How the platform itself is doing.
 *
 * Deliberately stat tiles and labelled rows rather than charts. There is no
 * time series here — signups are two numbers, and vendor status is a six-way
 * breakdown where three of the six are semantically neutral, which a stacked
 * bar would render as three indistinguishable greys. An operator opening this
 * wants "how many are suspended", which is a number, not a shape.
 *
 * Status colour only ever reinforces a label that is already there, so nothing
 * on this page depends on distinguishing two hues.
 */

interface Metrics {
  vendors: {
    total: number;
    published: number;
    byStatus: Record<string, number>;
    byPlan: Record<string, number>;
  };
  signups: { last30Days: number; previous30Days: number; change: number };
  marketplace: {
    ordersThisMonth: number;
    grossValueThisMonth: number;
    countedOrders: number;
  };
  revenue: {
    collectedThisMonth: Array<{
      currency: string;
      amount: number;
      invoices: number;
    }>;
    invoicesPaidThisMonth: number;
  };
  attention: {
    domainsAwaitingActivation: number;
    vendorsInArrearsOrSuspended: number;
  };
}

/** Statuses in lifecycle order, so the list reads as a funnel. */
const STATUS_ORDER = [
  'PENDING_VERIFICATION',
  'TRIALING',
  'ACTIVE',
  'PAST_DUE',
  'SUSPENDED',
  'CANCELLED',
] as const;

const STATUS_LABEL: Record<string, string> = {
  PENDING_VERIFICATION: 'Unverified',
  TRIALING: 'Trial',
  ACTIVE: 'Active',
  PAST_DUE: 'Past due',
  SUSPENDED: 'Suspended',
  CANCELLED: 'Cancelled',
};

/**
 * One step per state — no two rows share a colour, or the dot would imply
 * they are the same thing.
 *
 * Validated against a white card: adjacent CVD separation is fine for protan
 * (11.3) but 6.2 for tritan, and `#94a3b8` / `#fab219` sit under 3:1. Both are
 * legal here *only* because every row carries a visible label and its count in
 * ink — the colour reinforces, it never carries the meaning. **Do not remove
 * those labels to tidy the layout**; they are what makes this palette
 * accessible.
 */
const STATUS_COLOR: Record<string, string> = {
  PENDING_VERIFICATION: '#94a3b8',
  TRIALING: '#2a78d6',
  ACTIVE: '#0ca30c',
  PAST_DUE: '#fab219',
  SUSPENDED: '#d03b3b',
  CANCELLED: '#64748b',
};

function money(minorUnits: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(minorUnits / 100);
  } catch {
    return `${(minorUnits / 100).toFixed(0)} ${currency}`;
  }
}

export function PlatformMetrics() {
  const [data, setData] = useState<Metrics | null>(null);
  const customDomains = useLaunched('customDomains');

  useEffect(() => {
    let cancelled = false;

    fetch('/api/platform/metrics')
      .then(response => (response.ok ? response.json() : null))
      .then(body => {
        if (!cancelled && body?.data) setData(body.data);
        else if (!cancelled) toast.error('Could not load platform metrics');
      })
      .catch(() => {
        if (!cancelled) toast.error('Could not load platform metrics');
      });

    return () => {
      cancelled = true;
    };
  }, []);

  if (!data) return <Skeleton className="h-56 w-full" />;

  const { attention, signups, vendors } = data;
  const domainsWaiting = customDomains
    ? attention.domainsAwaitingActivation
    : 0;
  const needsAttention = domainsWaiting + attention.vendorsInArrearsOrSuspended;

  return (
    <section className="space-y-6">
      {needsAttention > 0 && (
        // First, because it is the only part of this page that is a to-do
        // list rather than a report.
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm">
          <span className="font-semibold text-amber-900">Needs attention</span>
          {domainsWaiting > 0 && (
            <Link
              href="/platform/domains"
              className="text-amber-900 underline underline-offset-2"
            >
              {domainsWaiting} domain
              {domainsWaiting === 1 ? '' : 's'} verified and waiting to be
              switched on
            </Link>
          )}
          {attention.vendorsInArrearsOrSuspended > 0 && (
            <span className="text-amber-900">
              {attention.vendorsInArrearsOrSuspended} vendor
              {attention.vendorsInArrearsOrSuspended === 1 ? '' : 's'} in
              arrears or suspended
            </span>
          )}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Tile
          label="Vendors"
          value={vendors.total.toLocaleString()}
          detail={`${vendors.published.toLocaleString()} with a live storefront`}
        />
        <Tile
          label="Signups, last 30 days"
          value={signups.last30Days.toLocaleString()}
          detail={changeLabel(signups.change, signups.previous30Days)}
        />
        <Tile
          label="Collected this month"
          value={
            data.revenue.collectedThisMonth.length === 0
              ? '—'
              : data.revenue.collectedThisMonth
                  .map(row => money(row.amount, row.currency))
                  .join(' · ')
          }
          detail={`${data.revenue.invoicesPaidThisMonth} invoice${
            data.revenue.invoicesPaidThisMonth === 1 ? '' : 's'
          } paid`}
        />
        <Tile
          label="Orders this month"
          value={data.marketplace.ordersThisMonth.toLocaleString()}
          // Named plainly: the platform charges a subscription and takes no
          // cut of this, so calling it "revenue" would be a lie.
          detail={`${data.marketplace.grossValueThisMonth.toLocaleString(
            undefined,
            { maximumFractionDigits: 0 }
          )} through vendor storefronts`}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Breakdown
          title="By status"
          total={vendors.total}
          rows={STATUS_ORDER.filter(
            status => (vendors.byStatus[status] ?? 0) > 0
          ).map(status => ({
            key: status,
            label: STATUS_LABEL[status] ?? status,
            count: vendors.byStatus[status] ?? 0,
            color: STATUS_COLOR[status],
          }))}
        />
        <Breakdown
          title="By plan"
          total={vendors.total}
          rows={Object.entries(vendors.byPlan)
            .sort((a, b) => b[1] - a[1])
            .map(([plan, count]) => ({
              key: plan,
              label: plan.charAt(0) + plan.slice(1).toLowerCase(),
              count,
              color: '#64748b',
            }))}
        />
      </div>
    </section>
  );
}

function changeLabel(change: number, previous: number): string {
  if (change === 0) return `Same as the 30 days before (${previous})`;
  // A plain difference, not a percentage: on small numbers a percentage change
  // reads as drama it has not earned.
  const direction = change > 0 ? 'up' : 'down';
  return `${direction} ${Math.abs(change)} on the 30 days before (${previous})`;
}

function Tile({
  label,
  value,
  detail,
}: Readonly<{ label: string; value: string; detail: string }>) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">
        {label}
      </p>
      <p className="mt-2 text-2xl font-semibold text-slate-900">{value}</p>
      <p className="mt-1 text-xs text-slate-500">{detail}</p>
    </div>
  );
}

function Breakdown({
  title,
  total,
  rows,
}: Readonly<{
  title: string;
  total: number;
  rows: Array<{ key: string; label: string; count: number; color: string }>;
}>) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <h2 className="text-sm font-semibold text-slate-900">{title}</h2>

      {rows.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">Nothing yet.</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {rows.map(row => {
            const share = total > 0 ? Math.round((row.count / total) * 100) : 0;
            return (
              <li key={row.key} className="flex items-center gap-3 text-sm">
                <span
                  aria-hidden
                  className="h-2.5 w-2.5 flex-none rounded-full"
                  style={{ backgroundColor: row.color }}
                />
                <span className="w-28 flex-none text-slate-700">
                  {row.label}
                </span>
                <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                  <span
                    className="block h-full rounded-full"
                    style={{
                      width: `${share}%`,
                      backgroundColor: row.color,
                    }}
                  />
                </span>
                {/* The number stays in ink — colour reinforces the row, it
                    never carries the meaning. */}
                <span className="w-14 flex-none text-right font-medium text-slate-900 tabular-nums">
                  {row.count.toLocaleString()}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
