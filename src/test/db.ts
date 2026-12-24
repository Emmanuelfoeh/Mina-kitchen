import bcrypt from 'bcryptjs';

import type { UserRole } from '@prisma/client';

import { db, closeDb } from '@/lib/db';

/**
 * Database fixtures for route-handler tests.
 *
 * These tests run against a real Postgres so the queries under test are the
 * queries that ship. They truncate between tests, so the guard below refuses
 * to run unless DATABASE_URL names a test database — pointing this at a
 * development database would wipe it.
 */

function assertTestDatabase(): void {
  const url = process.env.DATABASE_URL ?? '';
  if (!/test/i.test(url)) {
    throw new Error(
      'Refusing to run database tests: DATABASE_URL does not name a test ' +
        'database. Expected something like ..._test. Create one with:\n' +
        '  createdb mina_kitchen_test\n' +
        '  DATABASE_URL=<test url> npx prisma migrate deploy\n' +
        'and put it in .env.test'
    );
  }
}

/** Wipe every table. Order does not matter — CASCADE handles the graph. */
export async function resetDatabase(): Promise<void> {
  assertTestDatabase();
  await db.$executeRawUnsafe(`
    TRUNCATE TABLE
      order_items, order_addresses, orders, cart_items, carts, subscriptions,
      package_items, packages, customization_options, customizations,
      menu_items, menu_categories, addresses, users, vendors, audit_logs,
      vendor_invitations, email_verification_tokens, usage_counters,
      invoices, billing_events, domain_verifications
    RESTART IDENTITY CASCADE
  `);
}

export interface Fixtures {
  vendor: { id: string; subdomain: string };
  otherVendor: { id: string };
  customer: { id: string; email: string; role: string; vendorId: string };
  otherCustomer: { id: string; email: string; role: string; vendorId: string };
  admin: { id: string; email: string; role: string; vendorId: string };
  /** VENDOR_STAFF at the primary vendor — the day-to-day floor role. */
  staff: { id: string; email: string; role: string; vendorId: string };
  address: { id: string };
  /** $18.00, a required RADIO (Pepper) and an optional CHECKBOX (max 2). */
  jollof: {
    id: string;
    pepperId: string;
    lowId: string;
    hotId: string; // +1.50
    soldOutId: string;
    meatId: string;
    chickenId: string; // +5.00
    beefId: string; // +6.00
    goatId: string; // +7.00
  };
  /** $6.50, no required customizations. */
  plantain: { id: string; portionId: string; largeId: string };
  inactiveItem: { id: string };
}

/**
 * Build a complete vendor with a menu, plus a second vendor used to prove
 * cross-vendor isolation.
 */
export async function seedFixtures(): Promise<Fixtures> {
  assertTestDatabase();

  const vendor = await db.vendor.create({
    data: {
      name: 'Test Kitchen',
      subdomain: 'default',
      businessEmail: 'test@example.com',
      businessPhone: '000',
      status: 'ACTIVE',
      publishedAt: new Date(),
      settings: '{}',
    },
  });

  const otherVendor = await db.vendor.create({
    data: {
      name: 'Rival Kitchen',
      subdomain: 'rival',
      businessEmail: 'rival@example.com',
      businessPhone: '000',
      status: 'ACTIVE',
      publishedAt: new Date(),
      settings: '{}',
    },
  });

  const passwordHash = await bcrypt.hash('TestPass123', 4); // low cost: tests
  const mkUser = (email: string, role: UserRole, tid: string) =>
    db.user.create({
      data: {
        email,
        name: email,
        passwordHash,
        role,
        vendorId: tid,
        emailVerifiedAt: new Date(),
      },
    });

  const customer = await mkUser('customer@example.com', 'CUSTOMER', vendor.id);
  const otherCustomer = await mkUser(
    'other@example.com',
    'CUSTOMER',
    vendor.id
  );
  const admin = await mkUser('admin@example.com', 'VENDOR_OWNER', vendor.id);
  const staff = await mkUser('staff@example.com', 'VENDOR_STAFF', vendor.id);

  const address = await db.address.create({
    data: {
      userId: customer.id,
      street: '1 Test Street',
      city: 'Toronto',
      province: 'ON',
      postalCode: 'M5V3A8',
      isDefault: true,
    },
  });

  const category = await db.menuCategory.create({
    data: { name: 'Mains', description: 'Mains', vendorId: vendor.id },
  });

  const jollofItem = await db.menuItem.create({
    data: {
      name: 'Smokey Jollof Rice',
      slug: 'smokey-jollof-rice',
      description: 'Fire-wood smoked rice',
      basePrice: 18,
      image: '/x.png',
      tags: '[]',
      status: 'ACTIVE',
      vendorId: vendor.id,
      categoryId: category.id,
      customizations: {
        create: [
          {
            name: 'Pepper Level',
            type: 'RADIO',
            required: true,
            options: {
              create: [
                { name: 'Low', priceModifier: 0 },
                { name: 'Hot', priceModifier: 1.5 },
                { name: 'Sold Out', priceModifier: 0, isAvailable: false },
              ],
            },
          },
          {
            name: 'Extra Meat',
            type: 'CHECKBOX',
            required: false,
            maxSelections: 2,
            options: {
              create: [
                { name: 'Extra Chicken', priceModifier: 5 },
                { name: 'Extra Beef', priceModifier: 6 },
                { name: 'Extra Goat', priceModifier: 7 },
              ],
            },
          },
        ],
      },
    },
    include: { customizations: { include: { options: true } } },
  });

  const pepper = jollofItem.customizations.find(
    c => c.name === 'Pepper Level'
  )!;
  const meat = jollofItem.customizations.find(c => c.name === 'Extra Meat')!;
  const opt = (c: typeof pepper, name: string) =>
    c.options.find(o => o.name === name)!.id;

  const plantainItem = await db.menuItem.create({
    data: {
      name: 'Sweet Fried Plantain',
      slug: 'sweet-fried-plantain',
      description: 'Sweet plantain',
      basePrice: 6.5,
      image: '/x.png',
      tags: '[]',
      status: 'ACTIVE',
      vendorId: vendor.id,
      categoryId: category.id,
      customizations: {
        create: [
          {
            name: 'Portion',
            type: 'RADIO',
            required: false,
            options: { create: [{ name: 'Large', priceModifier: 2 }] },
          },
        ],
      },
    },
    include: { customizations: { include: { options: true } } },
  });

  const inactiveItem = await db.menuItem.create({
    data: {
      name: 'Retired Dish',
      slug: 'retired-dish',
      description: 'No longer served',
      basePrice: 10,
      image: '/x.png',
      tags: '[]',
      status: 'INACTIVE',
      vendorId: vendor.id,
      categoryId: category.id,
    },
  });

  return {
    vendor: { id: vendor.id, subdomain: vendor.subdomain },
    otherVendor: { id: otherVendor.id },
    customer,
    otherCustomer,
    admin,
    staff,
    address: { id: address.id },
    jollof: {
      id: jollofItem.id,
      pepperId: pepper.id,
      lowId: opt(pepper, 'Low'),
      hotId: opt(pepper, 'Hot'),
      soldOutId: opt(pepper, 'Sold Out'),
      meatId: meat.id,
      chickenId: opt(meat, 'Extra Chicken'),
      beefId: opt(meat, 'Extra Beef'),
      goatId: opt(meat, 'Extra Goat'),
    },
    plantain: {
      id: plantainItem.id,
      portionId: plantainItem.customizations[0].id,
      largeId: plantainItem.customizations[0].options[0].id,
    },
    inactiveItem: { id: inactiveItem.id },
  };
}

/** Call from `afterAll` so the pg pool closes and Jest can exit. */
export async function disconnect(): Promise<void> {
  await closeDb();
}
