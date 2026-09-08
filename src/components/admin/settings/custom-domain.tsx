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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

/**
 * Claiming your own domain.
 *
 * The screen has to make one thing obvious: typing the domain does nothing.
 * Ownership is proved with a TXT record, and the platform switches routing on
 * afterwards. A vendor who thinks step one was the whole thing will sit
 * waiting for a domain that never resolves.
 */

interface DomainState {
  domain: string;
  status: 'PENDING' | 'VERIFIED' | 'ACTIVE' | 'FAILED';
  lastError: string | null;
  attemptsLeft: number;
  record: { type: string; name: string; host: string; value: string };
}

const EXPLAIN: Record<DomainState['status'], string> = {
  PENDING: 'Waiting for the TXT record to appear in your DNS.',
  VERIFIED: 'Ownership confirmed. We’ll switch traffic on shortly.',
  ACTIVE: 'Live. Your storefront answers on this domain.',
  FAILED: 'We checked and could not confirm it. Fix the record and try again.',
};

export function CustomDomain() {
  const [state, setState] = useState<DomainState | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [denied, setDenied] = useState(false);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/admin/vendor/domain');
      if (response.status === 403) {
        setDenied(true);
        return;
      }
      const body = await response.json();
      if (response.ok) setState(body.data);
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function call(method: 'POST' | 'PATCH' | 'DELETE') {
    setBusy(true);
    try {
      const response = await fetch('/api/admin/vendor/domain', {
        method,
        ...(method === 'POST'
          ? {
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ domain: input }),
            }
          : {}),
      });
      const body = await response.json();

      if (!response.ok) {
        toast.error(body.error ?? 'That did not work');
        return;
      }

      setState(body.data);
      if (method === 'PATCH') {
        // Not verified yet is the ordinary case, not a failure — DNS takes
        // time to propagate, and saying so avoids a support ticket.
        if (body.success) {
          toast.success(body.message);
        } else {
          toast.info(body.message ?? 'Not visible yet');
        }
      }
      if (method === 'DELETE') {
        setInput('');
        toast.success('Domain removed');
      }
    } finally {
      setBusy(false);
    }
  }

  if (denied || !loaded) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Custom domain</CardTitle>
        <CardDescription>
          Serve your storefront on your own domain instead of a subdomain.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!state && (
          <div className="space-y-2">
            <Label htmlFor="domain">Your domain</Label>
            <div className="flex gap-2">
              <Input
                id="domain"
                placeholder="jollofhub.com"
                value={input}
                onChange={event => setInput(event.target.value)}
              />
              <Button disabled={busy || !input} onClick={() => call('POST')}>
                Claim
              </Button>
            </div>
          </div>
        )}

        {state && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="font-medium text-gray-900">{state.domain}</p>
              <span className="text-sm text-gray-600">
                {EXPLAIN[state.status]}
              </span>
            </div>

            {state.lastError && (
              <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                {state.lastError}
              </p>
            )}

            {state.status !== 'ACTIVE' && (
              <div className="space-y-2 rounded-md border border-gray-200 bg-gray-50 p-3">
                <p className="text-sm text-gray-700">
                  Add this record at your DNS provider, then check:
                </p>
                <dl className="grid gap-1 font-mono text-xs text-gray-800">
                  <div className="flex gap-2">
                    <dt className="w-16 text-gray-500">Type</dt>
                    <dd>{state.record.type}</dd>
                  </div>
                  <div className="flex gap-2">
                    <dt className="w-16 text-gray-500">Name</dt>
                    <dd className="break-all">{state.record.host}</dd>
                  </div>
                  <div className="flex gap-2">
                    <dt className="w-16 text-gray-500">Value</dt>
                    <dd className="break-all">{state.record.value}</dd>
                  </div>
                </dl>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              {state.status !== 'ACTIVE' && (
                <Button
                  size="sm"
                  disabled={busy || state.attemptsLeft === 0}
                  onClick={() => call('PATCH')}
                >
                  Check now
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => call('DELETE')}
              >
                Remove
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
