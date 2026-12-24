import type { ItemStatus } from '@prisma/client';

/**
 * Whether a dish can be ordered, in one place.
 *
 * The menu, the dish page and checkout each used to decide for themselves, and
 * disagreed: marking a dish "low stock" took it off the menu, and checkout
 * refused it while its own page still offered it.
 */
export const ORDERABLE_STATUSES: readonly ItemStatus[] = [
  'ACTIVE',
  'LOW_STOCK',
];

export function isOrderable(status: ItemStatus): boolean {
  return ORDERABLE_STATUSES.includes(status);
}

/** The same rule, for a query. */
export function orderableDishes(): { status: { in: ItemStatus[] } } {
  return { status: { in: [...ORDERABLE_STATUSES] } };
}

export const MENU_STATUS_LABELS: Record<ItemStatus, string> = {
  ACTIVE: 'Active',
  INACTIVE: 'Inactive',
  SOLD_OUT: 'Sold out',
  LOW_STOCK: 'Low stock',
};
