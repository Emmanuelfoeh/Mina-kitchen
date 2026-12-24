import type { ItemStatus } from '@prisma/client';

import { StatusPill, type StatusTone } from '@/components/ui/status';
import { MENU_STATUS_LABELS } from '@/lib/menu-status';

const TONES: Record<ItemStatus, StatusTone> = {
  ACTIVE: 'success',
  INACTIVE: 'neutral',
  SOLD_OUT: 'danger',
  LOW_STOCK: 'warning',
};

export function MenuStatusPill({ status }: { status: ItemStatus }) {
  return (
    <StatusPill tone={TONES[status]}>{MENU_STATUS_LABELS[status]}</StatusPill>
  );
}
