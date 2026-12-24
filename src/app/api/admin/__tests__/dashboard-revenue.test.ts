/**
 * @jest-environment node
 */

jest.mock('next/headers', () => ({
  headers: async () =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('@/test/request').currentTestHeaders(),
}));

import { db } from '@/lib/db';
import {
  resetDatabase,
  seedFixtures,
  disconnect,
  type Fixtures,
} from '@/test/db';
import { makeRequest, signTestToken, readJson } from '@/test/request';

import type { DashboardStats, OrderStats } from '@/types';

import { GET as stats } from '@/app/api/admin/dashboard/stats/route';
import { GET as orderStats } from '@/app/api/admin/orders/stats/route';

/**
 * The dashboard's revenue series.
 *
 * The query behind it used `groupBy: ['createdAt']`, which groups by the exact
 * timestamp. Every order carries its own to the millisecond, so a "daily"
 * series returned one row per order — three Saturday orders drew three points
 * all labelled "Sat". These tests pin the calendar-day grouping, and pin that
 * the raw SQL the fix needs carries its own vendor predicate: raw queries are
 * not scoped by the Prisma extension.
 */

let fixtures: Fixtures;
let token: string;

const DAY = 86_400_000;

/** Midday, `daysAgo` days back — far from any boundary the truncation cares about. */
function at(daysAgo: number, hour = 12): Date {
  const date = new Date(Date.now() - daysAgo * DAY);
  date.setHours(hour, 0, 0, 0);
  return date;
}

let sequence = 0;

async function placeOrder(opts: {
  vendorId: string;
  customerId: string;
  total: number;
  createdAt: Date;
  status?: 'DELIVERED' | 'PENDING' | 'CANCELLED';
  dishId?: string;
}) {
  sequence += 1;

  await db.order.create({
    data: {
      orderNumber: `T-${String(sequence).padStart(4, '0')}`,
      subtotal: opts.total,
      tax: 0,
      deliveryFee: 0,
      total: opts.total,
      status: opts.status ?? 'DELIVERED',
      deliveryType: 'DELIVERY',
      createdAt: opts.createdAt,
      vendorId: opts.vendorId,
      customerId: opts.customerId,
      ...(opts.dishId && {
        items: {
          create: {
            menuItemId: opts.dishId,
            quantity: 1,
            unitPrice: opts.total,
            totalPrice: opts.total,
            customizations: '[]',
          },
        },
      }),
    },
  });
}

async function fetchStats(range?: string) {
  const url = range
    ? `/api/admin/dashboard/stats?range=${range}`
    : '/api/admin/dashboard/stats';

  const { status, body } = await readJson<{ data: DashboardStats }>(
    await stats(makeRequest(url, { token }), undefined)
  );

  expect(status).toBe(200);
  return body.data;
}

beforeAll(async () => {
  await resetDatabase();
  fixtures = await seedFixtures();
  token = await signTestToken(fixtures.admin);
});

afterAll(disconnect);

describe('dashboard revenue series', () => {
  beforeEach(async () => {
    await db.order.deleteMany({});
  });

  // The bug, stated as a test: several orders on one calendar day are one
  // point on a daily chart.
  it('collapses same-day orders into a single bucket', async () => {
    await placeOrder({
      vendorId: fixtures.vendor.id,
      customerId: fixtures.customer.id,
      total: 20,
      createdAt: at(2, 9),
    });
    await placeOrder({
      vendorId: fixtures.vendor.id,
      customerId: fixtures.customer.id,
      total: 30,
      createdAt: at(2, 14),
    });
    await placeOrder({
      vendorId: fixtures.vendor.id,
      customerId: fixtures.customer.id,
      total: 50,
      createdAt: at(2, 20),
    });

    const data = await fetchStats('week');

    expect(data.dailyRevenue).toHaveLength(1);
    expect(data.dailyRevenue[0].revenue).toBe(100);
    expect(data.dailyRevenue[0].orders).toBe(3);
  });

  it('keeps separate days separate, in ascending order', async () => {
    await placeOrder({
      vendorId: fixtures.vendor.id,
      customerId: fixtures.customer.id,
      total: 10,
      createdAt: at(3),
    });
    await placeOrder({
      vendorId: fixtures.vendor.id,
      customerId: fixtures.customer.id,
      total: 25,
      createdAt: at(1),
    });

    const data = await fetchStats('week');

    expect(data.dailyRevenue).toHaveLength(2);
    expect(data.dailyRevenue.map(row => row.revenue)).toEqual([10, 25]);
    expect(new Date(data.dailyRevenue[0].date).getTime()).toBeLessThan(
      new Date(data.dailyRevenue[1].date).getTime()
    );
  });

  // Raw SQL is deliberately NOT rewritten by the vendor-scoping extension, so
  // the predicate has to be written out. If it were ever dropped, this is the
  // test that fails rather than a customer seeing a rival's takings.
  it('never counts another vendor’s orders', async () => {
    await placeOrder({
      vendorId: fixtures.vendor.id,
      customerId: fixtures.customer.id,
      total: 40,
      createdAt: at(1),
    });
    await placeOrder({
      vendorId: fixtures.otherVendor.id,
      customerId: fixtures.otherCustomer.id,
      total: 9999,
      createdAt: at(1),
    });

    const data = await fetchStats('week');

    expect(data.dailyRevenue).toHaveLength(1);
    expect(data.dailyRevenue[0].revenue).toBe(40);
  });

  it('counts only orders that represent money taken', async () => {
    await placeOrder({
      vendorId: fixtures.vendor.id,
      customerId: fixtures.customer.id,
      total: 60,
      createdAt: at(1),
      status: 'DELIVERED',
    });
    await placeOrder({
      vendorId: fixtures.vendor.id,
      customerId: fixtures.customer.id,
      total: 500,
      createdAt: at(1),
      status: 'CANCELLED',
    });
    await placeOrder({
      vendorId: fixtures.vendor.id,
      customerId: fixtures.customer.id,
      total: 700,
      createdAt: at(1),
      status: 'PENDING',
    });

    const data = await fetchStats('week');

    expect(data.dailyRevenue[0].revenue).toBe(60);
    expect(data.dailyRevenue[0].orders).toBe(1);
  });

  // The timeframe control used to style a tab and change nothing.
  it('widens the window for month, and defaults to week', async () => {
    await placeOrder({
      vendorId: fixtures.vendor.id,
      customerId: fixtures.customer.id,
      total: 15,
      createdAt: at(2),
    });
    await placeOrder({
      vendorId: fixtures.vendor.id,
      customerId: fixtures.customer.id,
      total: 80,
      createdAt: at(20),
    });

    const week = await fetchStats('week');
    expect(week.range).toBe('week');
    expect(week.dailyRevenue).toHaveLength(1);

    const month = await fetchStats('month');
    expect(month.range).toBe('month');
    expect(month.dailyRevenue).toHaveLength(2);

    const fallback = await fetchStats('nonsense');
    expect(fallback.range).toBe('week');
  });

  it('groups by month over a year', async () => {
    await placeOrder({
      vendorId: fixtures.vendor.id,
      customerId: fixtures.customer.id,
      total: 5,
      createdAt: at(1),
    });
    await placeOrder({
      vendorId: fixtures.vendor.id,
      customerId: fixtures.customer.id,
      total: 7,
      createdAt: at(2),
    });

    const data = await fetchStats('year');

    // Two orders a day apart belong to the same month unless they straddle a
    // boundary, in which case they are two — never more.
    expect(data.dailyRevenue.length).toBeLessThanOrEqual(2);
    expect(data.dailyRevenue.reduce((sum, r) => sum + r.revenue, 0)).toBe(12);
  });

  // No fabrication. The component used to draw an invented curve here.
  it('returns nothing at all when there is no revenue', async () => {
    const data = await fetchStats('week');
    expect(data.dailyRevenue).toEqual([]);
  });
});

/** Place orders for the first restaurant, each worth its total. */
async function placeOrders(
  ...orders: Array<
    Pick<Parameters<typeof placeOrder>[0], 'total' | 'status' | 'dishId'> & {
      daysAgo: number;
    }
  >
) {
  for (const { daysAgo, ...order } of orders) {
    await placeOrder({
      ...order,
      createdAt: new Date(Date.now() - daysAgo * DAY),
      vendorId: fixtures.vendor.id,
      customerId: fixtures.customer.id,
    });
  }
}

describe('dashboard cards', () => {
  beforeEach(async () => {
    await db.order.deleteMany({});
  });

  // The badge set the all-time total against one month, so it only ever rose.
  it('compares the last 30 days with the 30 before', async () => {
    await placeOrders(
      { total: 1000, daysAgo: 200 },
      { total: 100, daysAgo: 45 },
      { total: 100, daysAgo: 40 },
      { total: 150, daysAgo: 5 }
    );

    const { metrics } = await fetchStats();

    expect(metrics.totalRevenue).toEqual({ value: 1350, change: -25 });
    expect(metrics.totalOrders).toEqual({ value: 4, change: -50 });
    expect(metrics.avgOrderValue).toEqual({ value: 337.5, change: 50 });
  });

  it('claims no change when there is nothing to compare with', async () => {
    await placeOrders({ total: 20, daysAgo: 1 });

    const { metrics } = await fetchStats();

    expect(metrics.totalRevenue).toEqual({ value: 20, change: null });
    expect(metrics.totalOrders.change).toBeNull();
    expect(metrics.avgOrderValue.change).toBeNull();
  });

  // An unconfirmed order adds no revenue, so it cannot lower the average.
  it('averages over the orders the revenue came from', async () => {
    await placeOrders(
      { total: 30, daysAgo: 1 },
      { total: 50, daysAgo: 1, status: 'PENDING' }
    );

    const { metrics } = await fetchStats();

    expect(metrics.totalOrders.value).toBe(2);
    expect(metrics.avgOrderValue.value).toBe(30);
  });

  // The card read a revenue the server never sent.
  it('says what each popular dish brought in', async () => {
    const { jollof, plantain } = fixtures;
    await placeOrders(
      { total: 18, daysAgo: 1, dishId: jollof.id },
      { total: 19.5, daysAgo: 2, dishId: jollof.id },
      { total: 6.5, daysAgo: 1, dishId: plantain.id },
      { total: 500, daysAgo: 1, dishId: plantain.id, status: 'CANCELLED' }
    );

    const { popularDishes } = await fetchStats();

    expect(popularDishes).toEqual([
      {
        id: jollof.id,
        name: 'Smokey Jollof Rice',
        image: '/x.png',
        orderCount: 2,
        revenue: 37.5,
      },
      expect.objectContaining({ orderCount: 1, revenue: 6.5 }),
    ]);
  });
});

describe('order cards', () => {
  it('counts this restaurant’s orders under the names the cards read', async () => {
    await db.order.deleteMany({});
    await placeOrders(
      { total: 10, daysAgo: 3 },
      { total: 10, daysAgo: 0, status: 'PENDING' },
      { total: 10, daysAgo: 0 }
    );
    await placeOrder({
      vendorId: fixtures.otherVendor.id,
      customerId: fixtures.otherCustomer.id,
      total: 10,
      createdAt: new Date(),
    });

    const { status, body } = await readJson<{
      success: boolean;
      data: OrderStats;
    }>(
      await orderStats(
        makeRequest('/api/admin/orders/stats', { token }),
        undefined
      )
    );

    expect(status).toBe(200);
    expect(body).toEqual({
      success: true,
      data: {
        totalOrders: 3,
        pendingOrders: 1,
        outForDelivery: 0,
        todayOrders: 2,
        completedOrders: 1,
      },
    });
  });
});
