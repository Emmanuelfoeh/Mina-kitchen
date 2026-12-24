'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { queryKeys } from '@/lib/query-keys';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

/**
 * Record that payment arrived.
 *
 * Payment is arranged out of band — cash, e-transfer, or card on delivery —
 * so nothing advances `paymentStatus` automatically. Without this control it
 * stayed PENDING forever and there was no record of who had actually paid.
 */

const PAYMENT_STATUSES = [
  { value: 'PENDING', label: 'Pending', hint: 'Not collected yet' },
  { value: 'PROCESSING', label: 'Processing', hint: 'Transfer in flight' },
  { value: 'COMPLETED', label: 'Paid', hint: 'Payment received in full' },
  { value: 'FAILED', label: 'Failed', hint: 'Payment did not go through' },
  { value: 'REFUNDED', label: 'Refunded', hint: 'Money returned' },
] as const;

interface PaymentStatusUpdaterProps {
  orderId: string;
  currentStatus: string;
}

export function PaymentStatusUpdater({
  orderId,
  currentStatus,
}: Readonly<PaymentStatusUpdaterProps>) {
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState(currentStatus);
  const [isSaving, setIsSaving] = useState(false);

  const unchanged = selected === currentStatus;

  const save = async () => {
    setIsSaving(true);
    try {
      const response = await fetch(`/api/admin/orders/${orderId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paymentStatus: selected }),
      });

      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.error || 'Could not update payment status');
      }

      const label = PAYMENT_STATUSES.find(s => s.value === selected)?.label;
      toast.success('Payment status updated', {
        description: `Marked as ${label}.`,
      });
      await queryClient.invalidateQueries({
        queryKey: queryKeys.admin.orders.all(),
      });
    } catch (error) {
      setSelected(currentStatus);
      toast.error('Payment status not updated', {
        description:
          error instanceof Error ? error.message : 'Please try again.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select value={selected} onValueChange={setSelected}>
        <SelectTrigger className="w-44" aria-label="Payment status">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {PAYMENT_STATUSES.map(option => (
            <SelectItem key={option.value} value={option.value}>
              <span className="flex flex-col">
                <span>{option.label}</span>
                <span className="text-xs text-gray-500">{option.hint}</span>
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Button size="sm" onClick={save} disabled={unchanged || isSaving}>
        {isSaving ? 'Saving…' : 'Save'}
      </Button>
    </div>
  );
}
