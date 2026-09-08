/**
 * @jest-environment node
 */

jest.mock('next/headers', () => ({
  headers: async () =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('@/test/request').currentTestHeaders(),
}));

const sendStaffInvitation = jest.fn().mockResolvedValue(true);
jest.mock('@/lib/notifications', () => ({
  NotificationService: {
    sendStaffInvitation: (...args: unknown[]) => sendStaffInvitation(...args),
    sendOrderConfirmationNotification: jest.fn().mockResolvedValue(true),
  },
}));

import { db } from '@/lib/db';
import {
  assertWithinPlan,
  currentPeriod,
  currentUsage,
  PlanLimitError,
  recomputeUsage,
  recordUsage,
  usageSnapshot,
} from '@/lib/plan-limits';
import {
  resetDatabase,
  seedFixtures,
  disconnect,
  type Fixtures,
} from '@/test/db';
import { makeRequest, signTestToken, readJson } from '@/test/request';

import { POST as createItem } from '@/app/api/admin/menu/items/route';
import { POST as invite } from '@/app/api/admin/staff/invitations/route';
import { GET as usage } from '@/app/api/admin/vendor/usage/route';

jest.setTimeout(30_000);

let f: Fixtures;
let ownerToken: string;

beforeEach(async () => {
  await resetDatabase();
  f = await seedFixtures();
  ownerToken = await signTestToken(f.admin);
  sendStaffInvitation.mockClear();
  sendStaffInvitation.mockResolvedValue(true);
});

afterAll(disconnect);

/** Cap this vendor at `n` of `key`, via the per-vendor override. */
async function setLimit(key: string, n: number) {
  await db.vendor.update({
    where: { id: f.vendor.id },
    data: { settings: JSON.stringify({ [key]: n }) },
  });
}

async function addMenuItem(name: string) {
  const category = await db.menuCategory.findFirst({
    where: { vendorId: f.vendor.id },
  });
  return readJson<{ error?: string; limit?: number; upgradeTo?: string }>(
    await createItem(
      makeRequest('/api/admin/menu/items', {
        method: 'POST',
        token: ownerToken,
        body: {
          name,
          description: 'x',
          basePrice: 5,
          categoryId: category!.id,
          status: 'ACTIVE',
        },
      }),
      undefined
    )
  );
}

describe('limits are enforced on the write path', () => {
  it('refuses a menu item past the cap, with a 402 that says why', async () => {
    const existing = await db.menuItem.count({
      where: { vendorId: f.vendor.id },
    });
    await setLimit('maxMenuItems', existing);

    const { status, body } = await addMenuItem('One Too Many');

    // 402 rather than 403: this is not "you may not", it is "your plan does
    // not include this" — a different thing, and the one the UI can act on.
    expect(status).toBe(402);
    expect(body.limit).toBe(existing);
    expect(body.upgradeTo).toBeTruthy();
    expect(body.error).toMatch(/menu items/);

    expect(await db.menuItem.count({ where: { vendorId: f.vendor.id } })).toBe(
      existing
    );
  });

  it('allows the write that lands exactly on the cap', async () => {
    const existing = await db.menuItem.count({
      where: { vendorId: f.vendor.id },
    });
    await setLimit('maxMenuItems', existing + 1);

    const { status } = await addMenuItem('The Last One');
    expect(status).toBe(200);
  });

  it('cannot be bypassed by calling the API directly', async () => {
    // The whole point of Phase 4. The old gate was a React hook, so this
    // request — no browser, no UI — was limited by nothing at all.
    await setLimit('maxMenuItems', 0);
    const { status } = await addMenuItem('Straight To The API');
    expect(status).toBe(402);
  });

  it('lets an unlimited plan through', async () => {
    await db.vendor.update({
      where: { id: f.vendor.id },
      data: { plan: 'ENTERPRISE', settings: '{}' },
    });

    const { status } = await addMenuItem('Enterprise Dish');
    expect(status).toBe(200);
  });
});

describe('staff seats', () => {
  it('counts an outstanding invitation against the limit', async () => {
    // Two seats already used: the owner and the staff fixture.
    await setLimit('maxStaff', 3);

    const first = await readJson(
      await invite(
        makeRequest('/api/admin/staff/invitations', {
          method: 'POST',
          token: ownerToken,
          body: { email: 'chef@example.com', role: 'VENDOR_STAFF' },
        }),
        undefined
      )
    );
    expect(first.status).toBe(200);

    // The pending invitation is the third seat, so a fourth is refused —
    // it would become a staff member with nobody checking again.
    const second = await readJson<{ resource?: string }>(
      await invite(
        makeRequest('/api/admin/staff/invitations', {
          method: 'POST',
          token: ownerToken,
          body: { email: 'baker@example.com', role: 'VENDOR_STAFF' },
        }),
        undefined
      )
    );
    expect(second.status).toBe(402);
    expect(second.body.resource).toBe('staff');
  });

  it('lets a full vendor resend an existing invitation', async () => {
    await setLimit('maxStaff', 3);

    await invite(
      makeRequest('/api/admin/staff/invitations', {
        method: 'POST',
        token: ownerToken,
        body: { email: 'chef@example.com', role: 'VENDOR_STAFF' },
      }),
      undefined
    );

    // Now at the limit. Resending must still work: refusing it would strand
    // someone whose link got lost at exactly the moment they need it.
    const { status } = await readJson(
      await invite(
        makeRequest('/api/admin/staff/invitations', {
          method: 'POST',
          token: ownerToken,
          body: { email: 'chef@example.com', role: 'VENDOR_STAFF' },
        }),
        undefined
      )
    );
    expect(status).toBe(200);
  });
});

describe('the order counter', () => {
  it('counts within the transaction that creates the order', async () => {
    const period = currentPeriod();

    await db.$transaction(async tx => {
      await tx.order.create({
        data: {
          orderNumber: 'MK-COUNT-1',
          subtotal: 10,
          tax: 1,
          deliveryFee: 0,
          total: 11,
          status: 'PENDING',
          deliveryType: 'PICKUP',
          vendorId: f.vendor.id,
          customerId: f.customer.id,
        },
      });
      await recordUsage(tx, f.vendor.id, 'ordersPerMonth');
    });

    const counter = await db.usageCounter.findUnique({
      where: {
        vendorId_resource_period: {
          vendorId: f.vendor.id,
          resource: 'ordersPerMonth',
          period,
        },
      },
    });
    expect(counter?.count).toBe(1);
    expect(await currentUsage(f.vendor.id, 'ordersPerMonth')).toBe(1);
  });

  it('does not spend the allowance on an order that rolled back', async () => {
    await db
      .$transaction(async tx => {
        await recordUsage(tx, f.vendor.id, 'ordersPerMonth');
        throw new Error('checkout failed after counting');
      })
      .catch(() => {});

    expect(await currentUsage(f.vendor.id, 'ordersPerMonth')).toBe(0);
  });

  it('can be repaired when it has drifted', async () => {
    // A counter is a cache, and caches drift — a bad deploy, a manual edit.
    // The repair is what makes that an inconvenience rather than a vendor
    // locked out for the rest of the month.
    await db.order.createMany({
      data: [1, 2, 3].map(n => ({
        orderNumber: `MK-DRIFT-${n}`,
        subtotal: 10,
        tax: 1,
        deliveryFee: 0,
        total: 11,
        status: 'PENDING' as const,
        deliveryType: 'PICKUP' as const,
        vendorId: f.vendor.id,
        customerId: f.customer.id,
      })),
    });

    await recordUsage(db, f.vendor.id, 'ordersPerMonth', { by: 99 });
    expect(await currentUsage(f.vendor.id, 'ordersPerMonth')).toBe(99);

    expect(await recomputeUsage(f.vendor.id)).toBe(3);
    expect(await currentUsage(f.vendor.id, 'ordersPerMonth')).toBe(3);
  });

  it('starts each month fresh', async () => {
    const lastMonth = new Date();
    lastMonth.setUTCMonth(lastMonth.getUTCMonth() - 1);

    await recordUsage(db, f.vendor.id, 'ordersPerMonth', {
      by: 500,
      now: lastMonth,
    });

    // Last month's usage is not this month's problem.
    expect(await currentUsage(f.vendor.id, 'ordersPerMonth')).toBe(0);
  });
});

describe('the usage snapshot', () => {
  it('agrees with what enforcement would do', async () => {
    await setLimit('maxMenuItems', 2);
    const vendor = await db.vendor.findUnique({ where: { id: f.vendor.id } });

    const snapshot = await usageSnapshot(vendor!);
    expect(snapshot.limits.menuItems).toBe(2);
    expect(snapshot.exhausted).toContain('menuItems');

    // The screen said "full"; the write path must agree.
    await expect(assertWithinPlan(vendor!, 'menuItems')).rejects.toBeInstanceOf(
      PlanLimitError
    );
  });

  it('is served to an owner and withheld from staff', async () => {
    const owner = await usage(
      makeRequest('/api/admin/vendor/usage', { token: ownerToken }),
      undefined
    );
    expect(owner.status).toBe(200);

    const staff = await usage(
      makeRequest('/api/admin/vendor/usage', {
        token: await signTestToken(f.staff),
      }),
      undefined
    );
    // Usage is billing information, and staff do not hold `billing:manage`.
    expect(staff.status).toBe(403);
  });
});
