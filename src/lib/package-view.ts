import type { Prisma } from '@prisma/client';

import type { ScopedDb } from '@/lib/db-scoped';
import { safeJsonParse } from '@/lib/query-params';
import { generateSlug } from '@/lib/utils';
import type { Package } from '@/types';

/**
 * Reading packages, for the pages and the API alike.
 *
 * The pages used to fetch the API from one fixed address, which is one
 * restaurant's, so every other restaurant's packages were "not found".
 */

type PackageRow = Prisma.PackageGetPayload<{
  include: { includedItems: true };
}>;

export function toPackage(row: PackageRow): Package {
  return {
    ...row,
    type: row.type.toLowerCase() as Package['type'],
    price: Number(row.price),
    image: row.image ?? '',
    slug: row.slug ?? generateSlug(row.name),
    seoTitle: row.seoTitle ?? undefined,
    seoDescription: row.seoDescription ?? undefined,
    features: safeJsonParse<string[]>(row.features, []),
    includedItems: row.includedItems.map(item => ({
      menuItemId: item.menuItemId,
      quantity: item.quantity,
      includedCustomizations: safeJsonParse<string[]>(
        item.includedCustomizations,
        []
      ),
    })),
  };
}

export async function listPackages(db: ScopedDb): Promise<Package[]> {
  const rows = await db.package.findMany({
    where: { isActive: true },
    take: 100,
    include: { includedItems: true },
    orderBy: { createdAt: 'desc' },
  });

  return rows.map(toPackage);
}

/** One package on sale, with the dishes in it. */
export async function findPackageBySlug(db: ScopedDb, slug: string) {
  const include = {
    includedItems: {
      include: {
        menuItem: {
          include: {
            category: true,
            customizations: { include: { options: true } },
          },
        },
      },
    },
  } satisfies Prisma.PackageInclude;

  const row =
    (await db.package.findFirst({
      where: { slug, isActive: true },
      include,
    })) ??
    // Older packages were saved without a slug and are linked by name.
    (
      await db.package.findMany({
        where: { slug: null, isActive: true },
        include,
      })
    ).find(({ name }) => generateSlug(name) === slug);

  if (!row) return null;

  const pkg = toPackage(row);
  return {
    ...pkg,
    includedItems: pkg.includedItems.map((item, index) => {
      const dish = row.includedItems[index].menuItem;

      return {
        ...item,
        menuItem: {
          ...dish,
          basePrice: Number(dish.basePrice),
          tags: safeJsonParse<string[]>(dish.tags, []),
          customizations: dish.customizations.map(customization => ({
            ...customization,
            type: customization.type.toLowerCase(),
            options: customization.options.map(option => ({
              ...option,
              priceModifier: Number(option.priceModifier),
              isAvailable: true,
            })),
          })),
        },
      };
    }),
  };
}
