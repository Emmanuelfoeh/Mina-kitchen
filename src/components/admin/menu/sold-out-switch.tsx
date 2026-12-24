'use client';

import { Switch } from '@/components/ui/switch';
import { useUpdateMenuItemStatus } from '@/hooks/mutations';
import type { MenuItem } from '@/types';

/**
 * Takes a dish off sale, or puts it back, in one tap.
 *
 * It sends the status and nothing else, which is all floor staff may change.
 * One per row, so switching two dishes in a hurry does not mix them up.
 */
export function SoldOutSwitch({
  item,
}: {
  item: Pick<MenuItem, 'id' | 'name' | 'status'>;
}) {
  const { mutate, isPending, variables } = useUpdateMenuItemStatus();
  const status = isPending ? variables.status : item.status;

  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm whitespace-nowrap md:min-h-9">
      <Switch
        checked={status === 'SOLD_OUT'}
        disabled={isPending}
        aria-label={`${item.name} is sold out`}
        onCheckedChange={isSoldOut =>
          mutate({
            itemId: item.id,
            status: isSoldOut ? 'SOLD_OUT' : 'ACTIVE',
          })
        }
      />
      Sold out
    </label>
  );
}
