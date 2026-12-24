'use client';

import Link from 'next/link';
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
 * The setup wizard.
 *
 * A checklist over the real admin pages rather than a parallel set of forms:
 * branding is the settings page, the menu is the menu page. Filling in a
 * wizard copy of a form you will use for real ten minutes later is busywork,
 * and two copies of each form is two places to fix every future change.
 *
 * Every item is derived from actual data, so it cannot claim something is done
 * after it was undone, and progress survives closing the tab without anything
 * being persisted about the wizard itself.
 */

interface Onboarding {
  step: string | null;
  status: string;
  trialEndsAt: string | null;
  checklist: {
    emailVerified: boolean;
    branding: boolean;
    hours: boolean;
    menu: boolean;
  };
  published: boolean;
}

export function SetupChecklist() {
  const [data, setData] = useState<Onboarding | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/admin/vendor/onboarding');
      const body = await response.json();
      if (!response.ok) {
        toast.error(body.error ?? 'Could not load your setup');
        return;
      }
      setData(body.data);
    } catch {
      toast.error('Could not load your setup');
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount
    load();
  }, [load]);

  async function resendVerification() {
    setBusy(true);
    try {
      const response = await fetch('/api/auth/verify-email/resend', {
        method: 'POST',
      });
      const body = await response.json();
      if (!response.ok) {
        toast.error(body.error ?? 'Could not resend');
        return;
      }
      toast.success(body.message ?? 'Confirmation email sent');
    } finally {
      setBusy(false);
    }
  }

  async function dismiss() {
    setBusy(true);
    try {
      const response = await fetch('/api/admin/vendor/onboarding', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ skip: true }),
      });
      const body = await response.json();
      if (!response.ok) {
        toast.error(body.error ?? 'Could not save');
        return;
      }
      toast.success('Setup dismissed. You can finish anytime.');
      await load();
    } finally {
      setBusy(false);
    }
  }

  if (!data) return <Skeleton className="h-64 w-full" />;

  const { checklist } = data;

  return (
    <div className="space-y-6">
      {data.published ? (
        <Card className="border-green-200 bg-green-50">
          <CardHeader>
            <CardTitle className="text-green-900">
              Your storefront is live
            </CardTitle>
            <CardDescription className="text-green-800">
              Diners can order from you now.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Finish setting up</CardTitle>
            <CardDescription>
              Your storefront stays private until your email is confirmed and
              you have at least one dish on the menu.
            </CardDescription>
          </CardHeader>
        </Card>
      )}

      <Card>
        <CardContent className="divide-y divide-gray-100 pt-6">
          <Step
            done={checklist.emailVerified}
            title="Confirm your email"
            description="We sent you a link when you signed up."
            action={
              checklist.emailVerified ? null : (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={resendVerification}
                >
                  Resend
                </Button>
              )
            }
          />
          <Step
            done={checklist.branding}
            title="Add your logo and description"
            description="How your store introduces itself to diners."
            action={
              <Button variant="outline" size="sm" asChild>
                <Link href="/admin/settings">
                  {checklist.branding ? 'Edit' : 'Add'}
                </Link>
              </Button>
            }
          />
          <Step
            done={checklist.hours}
            title="Set your opening hours"
            description="Published as structured data, so search engines show them."
            action={
              <Button variant="outline" size="sm" asChild>
                <Link href="/admin/settings">
                  {checklist.hours ? 'Edit' : 'Add'}
                </Link>
              </Button>
            }
          />
          <Step
            done={checklist.menu}
            title="Add your first dish"
            description="This is what takes your storefront live."
            action={
              <Button variant="outline" size="sm" asChild>
                <Link href="/admin/menu/new">
                  {checklist.menu ? 'Add another' : 'Add a dish'}
                </Link>
              </Button>
            }
          />
        </CardContent>
      </Card>

      {!data.published && data.step && (
        <div className="flex justify-end">
          <Button variant="ghost" size="sm" disabled={busy} onClick={dismiss}>
            Dismiss this checklist
          </Button>
        </div>
      )}
    </div>
  );
}

function Step({
  done,
  title,
  description,
  action,
}: Readonly<{
  done: boolean;
  title: string;
  description: string;
  action: React.ReactNode;
}>) {
  return (
    <div className="flex items-center justify-between gap-4 py-4">
      <div className="flex min-w-0 items-start gap-3">
        <span
          aria-hidden
          className={
            done
              ? 'mt-0.5 flex h-5 w-5 flex-none items-center justify-center rounded-full bg-green-600 text-xs text-white'
              : 'mt-0.5 h-5 w-5 flex-none rounded-full border-2 border-gray-300'
          }
        >
          {done ? '✓' : ''}
        </span>
        <div className="min-w-0">
          <p className="font-medium text-gray-900">
            {title}
            <span className="sr-only">{done ? ' (done)' : ' (to do)'}</span>
          </p>
          <p className="text-sm text-gray-600">{description}</p>
        </div>
      </div>
      {action}
    </div>
  );
}
