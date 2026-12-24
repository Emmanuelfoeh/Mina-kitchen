import type { UserRole } from '@prisma/client';

import { db } from '@/lib/db';
import { disconnect, resetDatabase, seedFixtures } from '@/test/db';

import {
  DAILY,
  FORMER_STAFF,
  OPERATOR,
  ORDERED,
  PACKAGE,
  RIVAL_ONLY_SLUG,
  SEEDED_ORDER,
  SHARED_SLUG,
  STORES,
} from './stores';

/**
 * The Jest fixtures, plus a menu for the second restaurant and an order for the
 * first.
 *
 * `resetDatabase` refuses any database whose address does not contain `test`.
 */
export default async function globalSetup(): Promise<void> {
  await resetDatabase();
  const { vendor, customer, plantain, otherVendor, address } =
    await seedFixtures();

  // Placed before the dish was renamed and the saved address was edited.
  await db.order.create({
    data: {
      orderNumber: SEEDED_ORDER,
      vendorId: vendor.id,
      customerId: customer.id,
      deliveryType: 'DELIVERY',
      deliveryAddressId: address.id,
      deliveryAddress: {
        create: {
          street: ORDERED.street,
          city: 'Toronto',
          province: 'ON',
          postalCode: 'M5V3A8',
        },
      },
      subtotal: 6.5,
      tax: 0,
      deliveryFee: 0,
      total: 6.5,
      items: {
        create: {
          menuItemId: plantain.id,
          dishName: ORDERED.dish,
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
  // Nothing in it, for the category filter.
  await db.menuCategory.create({
    data: { name: 'Drinks', description: 'Drinks', vendorId: otherVendor.id },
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
      {
        name: DAILY.name,
        slug: DAILY.slug,
        description: 'Until it runs out',
        basePrice: 3000,
        tags: JSON.stringify([DAILY.tag]),
      },
    ].map(dish => ({
      tags: '[]',
      ...dish,
      image: '/x.png',
      status: 'ACTIVE' as const,
      vendorId: otherVendor.id,
      categoryId: category.id,
    })),
  });

  // On sale in both, so that nothing is hidden only for want of data.
  for (const [vendorId, menuItemId, price] of [
    [vendor.id, plantain.id, 40],
    [
      otherVendor.id,
      (
        await db.menuItem.findFirstOrThrow({
          where: { vendorId: otherVendor.id, slug: RIVAL_ONLY_SLUG },
        })
      ).id,
      9000,
    ],
  ] as const) {
    await db.package.create({
      data: {
        vendorId,
        name: PACKAGE.name,
        slug: PACKAGE.slug,
        description: 'Enough for four',
        type: 'WEEKLY',
        price,
        features: '[]',
        includedItems: {
          create: { menuItemId, quantity: 2, includedCustomizations: '[]' },
        },
      },
    });
  }

  // An owner and three orders that no test changes, for counting.
  const { passwordHash } = await db.user.findUniqueOrThrow({
    where: { id: customer.id },
  });
  const rivalUser = (email: string, role: UserRole, name = email) =>
    db.user.create({
      data: {
        email,
        name,
        role,
        passwordHash,
        vendorId: otherVendor.id,
        emailVerifiedAt: new Date(),
      },
    });
  await rivalUser('owner@rival.example.com', 'VENDOR_OWNER');
  await rivalUser('staff@rival.example.com', 'VENDOR_STAFF');
  await rivalUser(FORMER_STAFF.email, 'VENDOR_STAFF', FORMER_STAFF.name);
  await db.user.create({
    data: {
      ...OPERATOR,
      role: 'PLATFORM_ADMIN',
      passwordHash,
      vendorId: vendor.id,
    },
  });
  const diner = await rivalUser('diner@rival.example.com', 'CUSTOMER');
  const special = await db.menuItem.findFirstOrThrow({
    where: { vendorId: otherVendor.id, slug: RIVAL_ONLY_SLUG },
  });
  for (const [index, status] of (
    ['PENDING', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const
  ).entries()) {
    await db.order.create({
      data: {
        orderNumber: `RIVAL-${index + 1}`,
        vendorId: otherVendor.id,
        customerId: diner.id,
        status,
        currency: 'NGN',
        deliveryType: 'DELIVERY',
        subtotal: 6000,
        tax: 0,
        deliveryFee: 0,
        total: 6000,
        items: {
          create: {
            menuItemId: special.id,
            dishName: special.name,
            quantity: 1,
            unitPrice: 6000,
            totalPrice: 6000,
            customizations: '[]',
          },
        },
      },
    });
  }

  await disconnect();
}
