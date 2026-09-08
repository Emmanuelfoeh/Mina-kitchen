'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

/**
 * Billing, from the vendor's side.
 *
 * The thing this screen has to do well is tell someone in arrears what is
 * actually happening to their business — not show them a status enum. A failed
 * card does not close the storefront immediately, and a vendor who does not
 * know that will panic; a vendor who does not know the grace period ends on
 * Friday will not fix it.
 */

interface PurchasablePlan {
  plan: 'STARTER' | 'PROFESSIONAL' | 'ENTERPRISE';
  label: string;
  price: { amount: number; currency: string; interval: string } | null;
}

interface Invoice {
  id: string;
  amount: number;
  currency: string;
  status: 'PENDING' | 'PAID' | 'FAILED' | 'REFUNDED';
  paidAt: string | null;
  periodEnd: string | null;
  createdAt: string;
}

interface Billing {
  billingLive: boolean;
  planLabel: string;
  status: string;
  trialEndsAt: string | null;
  periodEndsAt: string | null;
  gracePeriodEndsAt: string | null;
  cancelAt: string | null;
  hasSubscription: boolean;
  storefrontOpen: boolean;
  banner: 'past_due' | null;
  manageUrl: string | null;
  plans: PurchasablePlan[];
  invoices: Invoice[];
}

/** Provider amounts are minor units — kobo, pesewas, cents. */
function money(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
    }).format(amount / 100);
  } catch {
    // An unfamiliar currency code should not blank the invoice table.
    return `${(amount / 100).toFixed(2)} ${currency}`;
  }
}

const day = (value: string | null) =>
  value ? new Date(value).toLocaleDateString() : null;

export function BillingPanel() {
  const [data, setData] = useState<Billing | null>(null);
  const [denied, setDenied] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/admin/billing');
      if (response.status === 403) {
        setDenied(true);
        return;
      }
      const body = await response.json();
      if (!response.ok) {
        toast.error(body.error ?? 'Could not load billing');
        return;
      }
      setData(body.data);
    } catch {
      toast.error('Could not load billing');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function subscribe(plan: PurchasablePlan['plan']) {
    setBusy(true);
    try {
      const response = await fetch('/api/admin/billing/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan }),
      });
      const body = await response.json();

      if (!response.ok) {
        toast.error(body.error ?? 'Could not start checkout');
        return;
      }
      // Off to the provider. No card details ever touch this application.
      window.location.href = body.data.url;
    } catch {
      toast.error('Could not start checkout');
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    if (
      !window.confirm(
        'Cancel your subscription? You keep access until the end of the period you have paid for.'
      )
    ) {
      return;
    }

    setBusy(true);
    try {
      const response = await fetch('/api/admin/billing', { method: 'DELETE' });
      const body = await response.json();
      if (!response.ok) {
        toast.error(body.error ?? 'Could not cancel');
        return;
      }
      toast.success(body.message ?? 'Subscription cancelled');
      await load();
    } finally {
      setBusy(false);
    }
  }

  if (denied) return null;
  if (!data) return <Skeleton className="h-72 w-full" />;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Billing</CardTitle>
        <CardDescription>
          You’re on the <strong>{data.planLabel}</strong> plan.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {!data.billingLive && (
          <p className="rounded-md border border-gray-200 bg-gray-50 p-3 text-sm text-gray-600">
            Online payment isn’t connected on this platform yet. Your account is
            unaffected — nothing here will charge you.
          </p>
        )}

        {data.banner === 'past_due' && (
          // The most important message on the page: they are still trading.
          <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            <strong>A payment didn’t go through.</strong> Your storefront is
            still open
            {day(data.gracePeriodEndsAt)
              ? ` until ${day(data.gracePeriodEndsAt)}`
              : ''}
            . Update your card before then to avoid interruption.
          </p>
        )}

        {data.cancelAt && (
          <p className="rounded-md border border-gray-200 bg-gray-50 p-3 text-sm text-gray-700">
            Your subscription ends on {day(data.cancelAt)}. You keep everything
            until then.
          </p>
        )}

        {data.status === 'TRIALING' && day(data.trialEndsAt) && (
          <p className="text-sm text-gray-600">
            Your trial runs until {day(data.trialEndsAt)}.
          </p>
        )}

        {data.hasSubscription && day(data.periodEndsAt) && (
          <p className="text-sm text-gray-600">
            Next charge on {day(data.periodEndsAt)}.
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          {data.manageUrl && (
            <Button variant="outline" size="sm" asChild>
              <a href={data.manageUrl} target="_blank" rel="noreferrer">
                Manage card
              </a>
            </Button>
          )}
          {data.hasSubscription && !data.cancelAt && (
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={cancel}
            >
              Cancel subscription
            </Button>
          )}
        </div>

        {!data.hasSubscription && data.billingLive && (
          <div className="space-y-2">
            <p className="text-sm font-medium text-gray-900">Choose a plan</p>
            <div className="grid gap-2 sm:grid-cols-3">
              {data.plans.map(plan => (
                <Button
                  key={plan.plan}
                  variant="outline"
                  disabled={busy || !plan.price}
                  onClick={() => subscribe(plan.plan)}
                  className="h-auto flex-col items-start gap-1 py-3"
                >
                  <span className="font-medium">{plan.label}</span>
                  <span className="text-xs text-gray-500">
                    {plan.price
                      ? `${money(plan.price.amount, plan.price.currency)} / ${plan.price.interval}`
                      : 'Not available'}
                  </span>
                </Button>
              ))}
            </div>
          </div>
        )}

        {data.invoices.length > 0 && (
          <div className="space-y-2">
            <p className="text-sm font-medium text-gray-900">Invoices</p>
            <ul className="divide-y divide-gray-100 text-sm">
              {data.invoices.map(invoice => (
                <li
                  key={invoice.id}
                  className="flex items-center justify-between gap-4 py-2"
                >
                  <span className="text-gray-600">
                    {day(invoice.paidAt ?? invoice.createdAt)}
                  </span>
                  <span className="font-medium text-gray-900">
                    {money(invoice.amount, invoice.currency)}
                  </span>
                  <span
                    className={
                      invoice.status === 'PAID'
                        ? 'text-green-700'
                        : invoice.status === 'FAILED'
                          ? 'text-red-600'
                          : 'text-gray-500'
                    }
                  >
                    {invoice.status.toLowerCase()}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
