import type { ScopedDb } from '@/lib/db-scoped';

/**
 * Whether every dish named in a package is on this restaurant's own menu.
 *
 * `PackageItem` has no `vendorId`, so the scoped client writes it as given.
 * Without this check a package could name another restaurant's dish, which
 * showed that dish to the wrong store and, through the foreign key, stopped its
 * owner deleting it.
 */
export async function areOwnDishes(
  db: ScopedDb,
  items: ReadonlyArray<{ menuItemId: string }>
): Promise<boolean> {
  const ids = [...new Set(items.map(item => item.menuItemId))];
  if (ids.length === 0) return true;

  return (
    (await db.menuItem.count({ where: { id: { in: ids } } })) === ids.length
  );
}

export const NOT_OWN_DISH =
  'A dish in this package is not on your menu. Remove it and try again.';
