'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

interface Entry {
  id: string;
  action: string;
  actorEmail: string | null;
  actorRole: string | null;
  impersonating: boolean;
  targetType: string;
  targetLabel: string | null;
  vendorSubdomain: string | null;
  before: unknown;
  after: unknown;
  ip: string | null;
  createdAt: string;
}

export function AuditViewer() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [action, setAction] = useState('');
  const [impersonatedOnly, setImpersonatedOnly] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (action) params.set('action', action);
      if (impersonatedOnly) params.set('impersonated', 'true');

      const response = await fetch(`/api/platform/audit?${params}`);
      if (!response.ok) {
        toast.error('Could not load the audit log');
        return;
      }
      setEntries((await response.json()).data.entries);
    } finally {
      setLoading(false);
    }
  }, [action, impersonatedOnly]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- refetch when the filters change
    load();
  }, [load]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Input
          placeholder="Filter by action, e.g. vendor. or billing."
          value={action}
          onChange={event => setAction(event.target.value)}
          className="max-w-xs bg-white"
        />
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={impersonatedOnly}
            onChange={event => setImpersonatedOnly(event.target.checked)}
          />
          Support sessions only
        </label>
      </div>

      {loading && <p className="text-sm text-slate-500">Loading…</p>}
      {!loading && entries.length === 0 && (
        <p className="text-sm text-slate-500">Nothing matches.</p>
      )}

      <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
        {entries.map(entry => (
          <li key={entry.id} className="p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <div className="min-w-0">
                <p className="font-medium text-slate-900">
                  <span className="font-mono text-sm">{entry.action}</span>
                  {entry.targetLabel ? ` · ${entry.targetLabel}` : ''}
                </p>
                <p className="text-sm text-slate-600">
                  {entry.actorEmail ?? 'system'}
                  {entry.actorRole ? ` (${entry.actorRole})` : ''}
                  {entry.vendorSubdomain ? ` · ${entry.vendorSubdomain}` : ''}
                  {entry.ip ? ` · ${entry.ip}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {/* The reason the log is worth keeping: an action taken during
                    a support session names the real person, not the vendor. */}
                {entry.impersonating && (
                  <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900">
                    support session
                  </span>
                )}
                <time className="text-xs text-slate-500">
                  {new Date(entry.createdAt).toLocaleString()}
                </time>
              </div>
            </div>

            {(entry.before !== null || entry.after !== null) && (
              <Button
                variant="ghost"
                size="sm"
                className="mt-1 h-auto px-0 text-xs"
                onClick={() =>
                  setExpanded(expanded === entry.id ? null : entry.id)
                }
              >
                {expanded === entry.id ? 'Hide' : 'Show'} what changed
              </Button>
            )}

            {expanded === entry.id && (
              <pre className="mt-2 overflow-x-auto rounded bg-slate-50 p-3 text-xs text-slate-700">
                {JSON.stringify(
                  { before: entry.before, after: entry.after },
                  null,
                  2
                )}
              </pre>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
