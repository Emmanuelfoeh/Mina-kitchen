/**
 * Two-tenant data-isolation check.
 *
 *   pnpm tsx scripts/verify-tenant-isolation.ts          # run + clean up
 *   pnpm tsx scripts/verify-tenant-isolation.ts --keep   # leave the test tenants
 *
 * Creates two disposable tenants ("iso-test-a" / "iso-test-b"), gives each its
 * own category / item / user / order, then asserts that every tenant-scoped
 * query returns only that tenant's rows and that cross-tenant lookups (by the
 * other tenant's id / email) return nothing. Does not touch the "default"
 * tenant or any real data.
 *
 * This exercises the Prisma `where: { tenantId }` layer. To also check the
 * request path (host -> subdomain -> getCurrentTenantId), run the dev server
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

async function ensureTenant(subdomain: string, tag: string) {
  return db.tenant.upsert({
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

async function seedTenant(tenantId: string, tag: string) {
  const category = await db.menuCategory.upsert({
    where: { tenantId_name: { tenantId, name: 'Mains' } },
    update: {},
    create: { tenantId, name: 'Mains', description: 'Mains', displayOrder: 1 },
  });

  const item = await db.menuItem.upsert({
    where: {
      tenantId_categoryId_name: {
        tenantId,
        categoryId: category.id,
        name: 'Jollof',
      },
    },
    update: {},
    create: {
      tenantId,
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
    where: { tenantId_email: { tenantId, email } },
    update: {},
    create: {
      tenantId,
      email,
      name: `${tag} Customer`,
      passwordHash: 'x',
      role: 'CUSTOMER',
    },
  });

  const orderNumber = 'ORD-0001';
  const order = await db.order.upsert({
    where: { tenantId_orderNumber: { tenantId, orderNumber } },
    update: {},
    create: {
      tenantId,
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

async function destroyTenant(tenantId: string) {
  // OrderItem -> MenuItem has no onDelete rule, so the Tenant cascade can hit
  // that FK. Remove order rows first, then let the cascade handle the rest.
  await db.orderItem.deleteMany({ where: { order: { tenantId } } });
  await db.order.deleteMany({ where: { tenantId } });
  await db.tenant.delete({ where: { id: tenantId } });
}

async function main() {
  const [tA, tB] = await Promise.all([
    ensureTenant(SUBDOMAINS[0], 'Alpha'),
    ensureTenant(SUBDOMAINS[1], 'Beta'),
  ]);
  if (tA.id === tB.id) throw new Error('Expected two distinct tenants');

  const A = await seedTenant(tA.id, 'Alpha');
  const B = await seedTenant(tB.id, 'Beta');

  console.log(
    `\nTenant A = ${tA.subdomain} (${tA.id})` +
      `\nTenant B = ${tB.subdomain} (${tB.id})\n`
  );

  // Lists are scoped
  const aItems = await db.menuItem.findMany({ where: { tenantId: tA.id } });
  const bItems = await db.menuItem.findMany({ where: { tenantId: tB.id } });
  check(
    "menuItem list for A holds only A's items",
    aItems.length === 1 && aItems[0].id === A.item.id
  );
  check(
    "menuItem list for B holds only B's items",
    bItems.length === 1 && bItems[0].id === B.item.id
  );

  // Cross-tenant single lookups return nothing
  check(
    "findFirst A cannot read B's item by id",
    (await db.menuItem.findFirst({
      where: { id: B.item.id, tenantId: tA.id },
    })) === null
  );
  check(
    "findFirst B cannot read A's category by id",
    (await db.menuCategory.findFirst({
      where: { id: A.category.id, tenantId: tB.id },
    })) === null
  );
  check(
    "user lookup is per-tenant (A's tenant + shared email finds A's user, not B's)",
    (
      await db.user.findUnique({
        where: { tenantId_email: { tenantId: tA.id, email: B.email } },
      })
    )?.id === A.user.id
  );
  check(
    'order for A is not visible under B',
    (await db.order.findFirst({
      where: { id: A.order.id, tenantId: tB.id },
    })) === null
  );

  // Same names coexist across tenants (compound-unique keys include tenantId)
  check(
    'identical category name exists in both tenants as distinct rows',
    A.category.name === B.category.name && A.category.id !== B.category.id
  );
  check(
    'identical order number exists in both tenants as distinct rows',
    A.order.orderNumber === B.order.orderNumber && A.order.id !== B.order.id
  );

  // Aggregates are scoped
  const aOrders = await db.order.count({ where: { tenantId: tA.id } });
  const bOrders = await db.order.count({ where: { tenantId: tB.id } });
  const totalOrders = await db.order.count();
  check(
    'per-tenant order counts are 1 each and never exceed the global total',
    aOrders === 1 && bOrders === 1 && aOrders + bOrders <= totalOrders
  );

  // orderItem has no tenantId column - it must be scoped via its parent order
  check(
    "orderItem scoped by parent order's tenant (B's line item not under A)",
    (await db.orderItem.count({
      where: { menuItemId: B.item.id, order: { tenantId: tA.id } },
    })) === 0 &&
      (await db.orderItem.count({
        where: { menuItemId: B.item.id, order: { tenantId: tB.id } },
      })) === 1
  );

  // Cleanup
  if (KEEP) {
    console.log(`\nLeaving ${SUBDOMAINS.join(' / ')} in place (--keep).`);
  } else {
    await destroyTenant(tA.id);
    await destroyTenant(tB.id);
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
