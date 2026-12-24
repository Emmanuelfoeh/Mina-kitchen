import { db } from '@/lib/db';
import { disconnect, resetDatabase, seedFixtures } from '@/test/db';

import { RIVAL_ONLY_SLUG, SEEDED_ORDER, SHARED_SLUG, STORES } from './stores';

/**
 * The Jest fixtures, plus a menu for the second restaurant and an order for the
 * first.
 *
 * `resetDatabase` refuses any database whose address does not contain `test`.
 */
export default async function globalSetup(): Promise<void> {
  await resetDatabase();
  const { vendor, customer, plantain, otherVendor } = await seedFixtures();

  await db.order.create({
    data: {
      orderNumber: SEEDED_ORDER,
      vendorId: vendor.id,
      customerId: customer.id,
      deliveryType: 'PICKUP',
      subtotal: 6.5,
      tax: 0,
      deliveryFee: 0,
      total: 6.5,
      items: {
        create: {
          menuItemId: plantain.id,
          quantity: 1,
          unitPrice: 6.5,
          totalPrice: 6.5,
          customizations: '[]',
        },
      },
    },
  });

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
