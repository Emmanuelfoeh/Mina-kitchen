import { db } from '@/lib/db';
import { disconnect, resetDatabase, seedFixtures } from '@/test/db';

import { RIVAL_ONLY_SLUG, SHARED_SLUG, STORES } from './stores';

/**
 * The Jest fixtures, plus a menu for the second restaurant.
 *
 * `resetDatabase` refuses any database whose address does not contain `test`.
 */
export default async function globalSetup(): Promise<void> {
  await resetDatabase();
  const { otherVendor } = await seedFixtures();

  await db.vendor.update({
    where: { id: otherVendor.id },
    data: { currency: 'NGN' },
  });
  const category = await db.menuCategory.create({
    data: { name: 'Mains', description: 'Mains', vendorId: otherVendor.id },
  });
  await db.menuItem.createMany({
    data: [
      {
        name: 'Smokey Jollof Rice',
        slug: SHARED_SLUG,
        description: STORES.rival.description,
        basePrice: 4500,
      },
      {
        name: 'Rival Special',
        slug: RIVAL_ONLY_SLUG,
        description: 'Not sold anywhere else',
        basePrice: 6000,
      },
    ].map(dish => ({
      ...dish,
      image: '/x.png',
      tags: '[]',
      status: 'ACTIVE' as const,
      vendorId: otherVendor.id,
      categoryId: category.id,
    })),
  });

  await disconnect();
}
