'use client';

import { useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

/**
 * Starting a support session.
 *
 * Two things this dialog exists to make deliberate rather than incidental.
 *
 * The **reason** is required and goes into the audit log, so "why was this
 * vendor's account opened" has an answer that is not a shrug. The **write**
 * choice defaults to off and has to be turned on knowingly — looking at a
 * vendor's orders should never become changing them by a misclick.
 *
 * Submitting does not sign anyone in here. It returns a sixty-second link to
 * the vendor's own host, which is where the session is actually created; the
 * console and the storefront are different domains and a cookie set here would
 * never travel.
 */

interface ImpersonateDialogProps {
  vendor: { id: string; name: string; subdomain: string } | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ImpersonateDialog({
  vendor,
  open,
  onOpenChange,
}: Readonly<ImpersonateDialogProps>) {
  const [reason, setReason] = useState('');
  const [write, setWrite] = useState(false);
  const [busy, setBusy] = useState(false);

  async function start() {
    if (!vendor) return;

    setBusy(true);
    try {
      const response = await fetch('/api/platform/impersonate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ vendorId: vendor.id, write, reason }),
      });
      const body = await response.json();

      if (!response.ok) {
        toast.error(body.error ?? 'Could not start the session');
        return;
      }

      // Opened rather than navigated to: the operator keeps their console in
      // the tab they were working in, and the support session lives in its
      // own — which also makes "which one am I in" answerable by looking.
      window.open(body.data.url, '_blank', 'noopener');

      onOpenChange(false);
      setReason('');
      setWrite(false);
      toast.success(`Support session opened for ${vendor.name}.`);
    } catch {
      toast.error('Could not start the session');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>View as {vendor?.name}</DialogTitle>
          <DialogDescription>
            You&apos;ll see their admin as their owner does. Everything you do
            is recorded against your name, not theirs.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="impersonate-reason">Reason</Label>
            <Input
              id="impersonate-reason"
              placeholder="e.g. Investigating a refund they reported"
              value={reason}
              onChange={event => setReason(event.target.value)}
              maxLength={200}
            />
            <p className="text-xs text-slate-500">
              Recorded in the audit log alongside your name.
            </p>
          </div>

          <label className="flex items-start gap-3 rounded-md border border-slate-200 p-3">
            <input
              type="checkbox"
              className="mt-1"
              checked={write}
              onChange={event => setWrite(event.target.checked)}
            />
            <span className="text-sm">
              <span className="font-medium text-slate-900">Allow changes</span>
              <span className="block text-slate-600">
                Off by default. Leave it off unless you intend to edit something
                on their behalf.
              </span>
            </span>
          </label>

          {write && (
            <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              Anything you change will be real, and will appear in their store
              as if the owner had done it — the log will show it was you.
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={start} disabled={busy || reason.trim().length === 0}>
            {busy ? 'Starting…' : 'Open session'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
