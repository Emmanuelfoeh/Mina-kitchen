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

import { GET as stats } from '@/app/api/admin/dashboard/stats/route';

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
    },
  });
}

async function fetchStats(range?: string) {
  const url = range
    ? `/api/admin/dashboard/stats?range=${range}`
    : '/api/admin/dashboard/stats';

  const { status, body } = await readJson<{
    dailyRevenue: Array<{ date: string; revenue: number; orders: number }>;
    range: string;
  }>(await stats(makeRequest(url, { token }), undefined));

  expect(status).toBe(200);
  return body;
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
