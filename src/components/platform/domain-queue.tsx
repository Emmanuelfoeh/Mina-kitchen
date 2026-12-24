'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';

interface DomainRow {
  id: string;
  domain: string;
  status: 'PENDING' | 'VERIFIED' | 'ACTIVE' | 'FAILED';
  verifiedAt: string | null;
  activatedAt: string | null;
  lastError: string | null;
  recordName: string;
  vendor: { id: string; name: string; subdomain: string; status: string };
}

const STATUS_TONE: Record<DomainRow['status'], string> = {
  PENDING: 'bg-slate-100 text-slate-700',
  VERIFIED: 'bg-blue-100 text-blue-800',
  ACTIVE: 'bg-green-100 text-green-800',
  FAILED: 'bg-red-100 text-red-800',
};

export function DomainQueue() {
  const [rows, setRows] = useState<DomainRow[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const response = await fetch('/api/platform/domains');
    if (!response.ok) {
      toast.error('Could not load domains');
      return;
    }
    setRows((await response.json()).data.domains);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount
    load();
  }, [load]);

  async function act(row: DomainRow, method: 'POST' | 'DELETE') {
    setBusy(row.id);
    try {
      const response = await fetch(`/api/platform/domains/${row.id}`, {
        method,
      });
      const body = await response.json();
      if (!response.ok) {
        toast.error(body.error ?? 'That did not work');
        await load();
        return;
      }
      toast.success(
        method === 'POST' ? 'Domain is live' : 'Domain switched off'
      );
      await load();
    } finally {
      setBusy(null);
    }
  }

  if (!rows) return <p className="text-sm text-slate-500">Loading…</p>;
  if (rows.length === 0) {
    return <p className="text-sm text-slate-500">No domains claimed yet.</p>;
  }

  return (
    <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
      {rows.map(row => (
        <li key={row.id} className="flex flex-wrap items-center gap-4 p-4">
          <div className="min-w-0 flex-1">
            <p className="font-medium text-slate-900">{row.domain}</p>
            <p className="text-sm text-slate-600">
              {row.vendor.name} · {row.vendor.subdomain}
            </p>
            {row.lastError && (
              <p className="mt-1 text-sm text-red-600">{row.lastError}</p>
            )}
            {row.status === 'PENDING' && (
              <p className="mt-1 font-mono text-xs text-slate-500">
                TXT {row.recordName}
              </p>
            )}
          </div>

          <span
            className={`rounded px-2 py-1 text-xs font-medium ${STATUS_TONE[row.status]}`}
          >
            {row.status.toLowerCase()}
          </span>

          {/* Only a verified domain can be switched on, and the server
              re-checks DNS before it does. */}
          {row.status === 'VERIFIED' && (
            <Button
              size="sm"
              disabled={busy === row.id}
              onClick={() => act(row, 'POST')}
            >
              Activate
            </Button>
          )}
          {row.status === 'ACTIVE' && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy === row.id}
              onClick={() => act(row, 'DELETE')}
            >
              Switch off
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}
