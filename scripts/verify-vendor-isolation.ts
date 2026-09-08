/**
 * Two-vendor data-isolation check.
 *
 *   pnpm tsx scripts/verify-vendor-isolation.ts          # run + clean up
 *   pnpm tsx scripts/verify-vendor-isolation.ts --keep   # leave the test vendors
 *
 * Creates two disposable vendors ("iso-test-a" / "iso-test-b"), gives each its
 * own category / item / user / order, then asserts that every vendor-scoped
 * query returns only that vendor's rows and that cross-vendor lookups (by the
 * other vendor's id / email) return nothing. Does not touch the "default"
 * vendor or any real data.
 *
 * This exercises the Prisma `where: { vendorId }` layer. To also check the
 * request path (host -> subdomain -> getCurrentVendorId), run the dev server
 * and compare, e.g.:
 *   curl -s -H 'Host: iso-test-a.localhost'  localhost:3000/api/menu/items
 *   curl -s -H 'Host: iso-test-b.localhost'  localhost:3000/api/menu/items
 */
// Standalone script: load .env itself. `@/lib/db` no longer does it.
import 'dotenv/config';

import { db } from '../src/lib/db';

const KEEP = process.argv.includes('--keep');
const SUBDOMAINS = ['iso-test-a', 'iso-test-b'] as const;

let failures = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? '  ✓' : '  ✗'} ${name}`);
  if (!ok) failures++;
}

async function ensureVendor(subdomain: string, tag: string) {
  return db.vendor.upsert({
    where: { subdomain },
    update: {},
    create: {
      subdomain,
      name: `${tag} Test Kitchen`,
      businessEmail: `owner@${subdomain}.example`,
      businessPhone: '000-000-0000',
      plan: 'ENTERPRISE',
      status: 'ACTIVE',
      settings: '{}',
    },
  });
}

async function seedVendor(vendorId: string, tag: string) {
  const category = await db.menuCategory.upsert({
    where: { vendorId_name: { vendorId, name: 'Mains' } },
    update: {},
    create: { vendorId, name: 'Mains', description: 'Mains', displayOrder: 1 },
  });

  const item = await db.menuItem.upsert({
    where: {
      vendorId_categoryId_name: {
        vendorId,
        categoryId: category.id,
        name: 'Jollof',
      },
    },
    update: {},
    create: {
      vendorId,
      categoryId: category.id,
      name: 'Jollof',
      slug: 'jollof',
      description: 'Jollof rice',
      basePrice: 15,
      image: '/placeholder-food.svg',
      tags: '[]',
    },
  });

  const email = 'customer@example.test';
  const user = await db.user.upsert({
    where: { vendorId_email: { vendorId, email } },
    update: {},
    create: {
      vendorId,
      email,
      name: `${tag} Customer`,
      passwordHash: 'x',
      role: 'CUSTOMER',
    },
  });

  const orderNumber = 'ORD-0001';
  const order = await db.order.upsert({
    where: { vendorId_orderNumber: { vendorId, orderNumber } },
    update: {},
    create: {
      vendorId,
      orderNumber,
      customerId: user.id,
      subtotal: 15,
      tax: 0,
      deliveryFee: 0,
      total: 15,
      deliveryType: 'PICKUP',
      items: {
        create: [
          {
            menuItemId: item.id,
            quantity: 1,
            unitPrice: 15,
            totalPrice: 15,
            customizations: '[]',
          },
        ],
      },
    },
  });

  return { category, item, user, order, email };
}

async function destroyVendor(vendorId: string) {
  // OrderItem -> MenuItem has no onDelete rule, so the Vendor cascade can hit
  // that FK. Remove order rows first, then let the cascade handle the rest.
  await db.orderItem.deleteMany({ where: { order: { vendorId } } });
  await db.order.deleteMany({ where: { vendorId } });
  await db.vendor.delete({ where: { id: vendorId } });
}

async function main() {
  const [tA, tB] = await Promise.all([
    ensureVendor(SUBDOMAINS[0], 'Alpha'),
    ensureVendor(SUBDOMAINS[1], 'Beta'),
  ]);
  if (tA.id === tB.id) throw new Error('Expected two distinct vendors');

  const A = await seedVendor(tA.id, 'Alpha');
  const B = await seedVendor(tB.id, 'Beta');

  console.log(
    `\nVendor A = ${tA.subdomain} (${tA.id})` +
      `\nVendor B = ${tB.subdomain} (${tB.id})\n`
  );

  // Lists are scoped
  const aItems = await db.menuItem.findMany({ where: { vendorId: tA.id } });
  const bItems = await db.menuItem.findMany({ where: { vendorId: tB.id } });
  check(
    "menuItem list for A holds only A's items",
    aItems.length === 1 && aItems[0].id === A.item.id
  );
  check(
    "menuItem list for B holds only B's items",
    bItems.length === 1 && bItems[0].id === B.item.id
  );

  // Cross-vendor single lookups return nothing
  check(
    "findFirst A cannot read B's item by id",
    (await db.menuItem.findFirst({
      where: { id: B.item.id, vendorId: tA.id },
    })) === null
  );
  check(
    "findFirst B cannot read A's category by id",
    (await db.menuCategory.findFirst({
      where: { id: A.category.id, vendorId: tB.id },
    })) === null
  );
  check(
    "user lookup is per-vendor (A's vendor + shared email finds A's user, not B's)",
    (
      await db.user.findUnique({
        where: { vendorId_email: { vendorId: tA.id, email: B.email } },
      })
    )?.id === A.user.id
  );
  check(
    'order for A is not visible under B',
    (await db.order.findFirst({
      where: { id: A.order.id, vendorId: tB.id },
    })) === null
  );

  // Same names coexist across vendors (compound-unique keys include vendorId)
  check(
    'identical category name exists in both vendors as distinct rows',
    A.category.name === B.category.name && A.category.id !== B.category.id
  );
  check(
    'identical order number exists in both vendors as distinct rows',
    A.order.orderNumber === B.order.orderNumber && A.order.id !== B.order.id
  );

  // Aggregates are scoped
  const aOrders = await db.order.count({ where: { vendorId: tA.id } });
  const bOrders = await db.order.count({ where: { vendorId: tB.id } });
  const totalOrders = await db.order.count();
  check(
    'per-vendor order counts are 1 each and never exceed the global total',
    aOrders === 1 && bOrders === 1 && aOrders + bOrders <= totalOrders
  );

  // orderItem has no vendorId column - it must be scoped via its parent order
  check(
    "orderItem scoped by parent order's vendor (B's line item not under A)",
    (await db.orderItem.count({
      where: { menuItemId: B.item.id, order: { vendorId: tA.id } },
    })) === 0 &&
      (await db.orderItem.count({
        where: { menuItemId: B.item.id, order: { vendorId: tB.id } },
      })) === 1
  );

  // Cleanup
  if (KEEP) {
    console.log(`\nLeaving ${SUBDOMAINS.join(' / ')} in place (--keep).`);
  } else {
    await destroyVendor(tA.id);
    await destroyVendor(tB.id);
    console.log(`\nCleaned up ${SUBDOMAINS.join(' / ')}.`);
  }

  console.log(
    failures === 0
      ? '\n✅ All isolation checks passed.'
      : `\n❌ ${failures} isolation check(s) failed.`
  );
  process.exit(failures === 0 ? 0 : 1);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
