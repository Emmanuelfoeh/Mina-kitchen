/**
 * @jest-environment node
 */

jest.mock('next/headers', () => ({
  headers: async () =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('@/test/request').currentTestHeaders(),
}));

// `after()` runs work once the response is flushed. Tests have no such
// lifecycle, so capture the callbacks *without* invoking them — that is what
// lets a test assert the route registered the work rather than awaiting it
// inline. `runAfterCallbacks()` then plays them deliberately.
const afterCallbacks: Array<() => unknown> = [];
jest.mock('next/server', () => {
  const actual = jest.requireActual('next/server');
  return {
    ...actual,
    after: (fn: () => unknown) => {
      afterCallbacks.push(fn);
    },
  };
});

async function runAfterCallbacks(): Promise<void> {
  const pending = afterCallbacks.splice(0);
  await Promise.all(pending.map(fn => fn()));
}

const sendOrderStatusNotification = jest.fn().mockResolvedValue(true);
jest.mock('@/lib/notifications', () => ({
  NotificationService: {
    sendOrderStatusNotification: (...args: unknown[]) =>
      sendOrderStatusNotification(...args),
  },
}));

import { db } from '@/lib/db';
import {
  resetDatabase,
  seedFixtures,
  disconnect,
  type Fixtures,
} from '@/test/db';
import { makeRequest, signTestToken, readJson } from '@/test/request';

import { PATCH as bulkUpdate } from '../orders/route';

jest.setTimeout(30_000);

let f: Fixtures;
let adminToken: string;

beforeEach(async () => {
  await resetDatabase();
  f = await seedFixtures();
  adminToken = await signTestToken(f.admin);
  sendOrderStatusNotification.mockClear();
  afterCallbacks.length = 0;
});

afterAll(disconnect);

let orderCounter = 0;

async function makeOrder(status: string) {
  orderCounter += 1;
  return db.order.create({
    data: {
      orderNumber: `ORD-TEST-${orderCounter}`,
      vendorId: f.vendor.id,
      customerId: f.customer.id,
      subtotal: 18,
      tax: 2.34,
      deliveryFee: 5.99,
      total: 26.33,
      status: status as 'PENDING',
      deliveryType: 'DELIVERY',
      paymentStatus: 'PENDING',
    },
  });
}

async function bulk(body: unknown, token: string | null = adminToken) {
  return readJson(
    await bulkUpdate(
      makeRequest('/api/admin/orders', {
        method: 'PATCH',
        body,
        token: token ?? undefined,
      }),
      undefined
    )
  );
}

describe('PATCH /api/admin/orders — input validation', () => {
  it('requires an admin', async () => {
    const customerToken = await signTestToken(f.customer);
    const order = await makeOrder('PENDING');
    const { status } = await bulk(
      { orderIds: [order.id], status: 'CONFIRMED', bulkAction: true },
      customerToken
    );
    expect(status).toBe(403);
  });

  it.each([
    ['missing orderIds', { status: 'CONFIRMED', bulkAction: true }],
    ['empty orderIds', { orderIds: [], status: 'CONFIRMED', bulkAction: true }],
    [
      'orderIds not an array',
      { orderIds: 'all', status: 'CONFIRMED', bulkAction: true },
    ],
    [
      'invalid status',
      { orderIds: ['x'], status: 'NOT_A_STATUS', bulkAction: true },
    ],
    ['missing status', { orderIds: ['x'], bulkAction: true }],
  ])('rejects %s with a 400', async (_label, body) => {
    // These used to reach Prisma uncast and surface as a 500.
    const { status } = await bulk(body);
    expect(status).toBe(400);
  });

  it('rejects more than 100 orders at once', async () => {
    const { status } = await bulk({
      orderIds: Array.from({ length: 101 }, (_, i) => `id-${i}`),
      status: 'CONFIRMED',
      bulkAction: true,
    });
    expect(status).toBe(400);
  });
});

describe('PATCH /api/admin/orders — status transitions', () => {
  it('applies a legal transition', async () => {
    const order = await makeOrder('PENDING');
    const { status, body } = await bulk({
      orderIds: [order.id],
      status: 'CONFIRMED',
      bulkAction: true,
    });

    expect(status).toBe(200);
    expect((body.data as { updated: number }).updated).toBe(1);
    expect(
      (await db.order.findUniqueOrThrow({ where: { id: order.id } })).status
    ).toBe('CONFIRMED');
  });

  it('refuses to move a DELIVERED order back to PENDING', async () => {
    const order = await makeOrder('DELIVERED');
    const { status, body } = await bulk({
      orderIds: [order.id],
      status: 'PENDING',
      bulkAction: true,
    });

    expect(status).toBe(200);
    const data = body.data as { updated: number; skipped: unknown[] };
    expect(data.updated).toBe(0);
    expect(data.skipped).toHaveLength(1);
    expect(
      (await db.order.findUniqueOrThrow({ where: { id: order.id } })).status
    ).toBe('DELIVERED');
  });

  it('moves what it can and reports what it cannot', async () => {
    // An admin selecting a mixed batch should not be blocked by one bad row.
    const movable = await makeOrder('PENDING');
    const terminal = await makeOrder('CANCELLED');

    const { body } = await bulk({
      orderIds: [movable.id, terminal.id],
      status: 'CONFIRMED',
      bulkAction: true,
    });

    const data = body.data as {
      updated: number;
      skipped: Array<{ id: string }>;
    };
    expect(data.updated).toBe(1);
    expect(data.skipped.map(s => s.id)).toEqual([terminal.id]);
  });

  it('never touches another vendor’s orders', async () => {
    const mine = await makeOrder('PENDING');
    const theirs = await db.order.create({
      data: {
        orderNumber: 'ORD-RIVAL-1',
        vendorId: f.otherVendor.id,
        customerId: f.customer.id,
        subtotal: 1,
        tax: 0,
        deliveryFee: 0,
        total: 1,
        status: 'PENDING',
        deliveryType: 'PICKUP',
        paymentStatus: 'PENDING',
      },
    });

    await bulk({
      orderIds: [mine.id, theirs.id],
      status: 'CONFIRMED',
      bulkAction: true,
    });

    expect(
      (await db.order.findUniqueOrThrow({ where: { id: theirs.id } })).status
    ).toBe('PENDING');
  });
});

describe('PATCH /api/admin/orders — notifications', () => {
  it('sends them after the response, not inside it', async () => {
    const orders = await Promise.all(
      ['PENDING', 'PENDING', 'PENDING'].map(makeOrder)
    );

    await bulk({
      orderIds: orders.map(o => o.id),
      status: 'CONFIRMED',
      bulkAction: true,
    });

    // Nothing sent while the request was being served — the whole point of
    // moving this out: a hundred orders meant a hundred serial sends.
    expect(sendOrderStatusNotification).not.toHaveBeenCalled();

    await runAfterCallbacks();
    expect(sendOrderStatusNotification).toHaveBeenCalledTimes(3);
  });

  it('does not notify for orders that could not move', async () => {
    const terminal = await makeOrder('DELIVERED');
    await bulk({
      orderIds: [terminal.id],
      status: 'PENDING',
      bulkAction: true,
    });

    await runAfterCallbacks();
    expect(sendOrderStatusNotification).not.toHaveBeenCalled();
  });

  it('still succeeds when a notification fails', async () => {
    sendOrderStatusNotification.mockRejectedValueOnce(new Error('smtp down'));
    const orders = await Promise.all(['PENDING', 'PENDING'].map(makeOrder));

    const { status } = await bulk({
      orderIds: orders.map(o => o.id),
      status: 'CONFIRMED',
      bulkAction: true,
    });

    expect(status).toBe(200);
    await runAfterCallbacks();
    // Both orders moved despite one send failing.
    expect(await db.order.count({ where: { status: 'CONFIRMED' } })).toBe(2);
  });
});
