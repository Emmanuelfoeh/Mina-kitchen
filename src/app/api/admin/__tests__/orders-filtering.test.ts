/**
 * @jest-environment node
 */

jest.mock('next/headers', () => ({
  headers: async () =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('@/test/request').currentTestHeaders(),
}));

jest.mock('@/lib/notifications', () => ({
  NotificationService: {
    sendOrderConfirmationNotification: jest.fn().mockResolvedValue(true),
    sendOrderStatusUpdate: jest.fn().mockResolvedValue(true),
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

import { GET as listOrders } from '@/app/api/admin/orders/route';
import { GET as exportOrders } from '@/app/api/admin/orders/export/route';

/**
 * The admin's order filters, and the export that must agree with them.
 *
 * The search box, status select and sort select were rendered on the page and
 * wired to nothing: `OrdersTable` passed `search: ''` and `status: undefined`
 * whatever was on screen, while this API had implemented all three since it
 * was written. These tests pin the API contract the UI now depends on, and
 * pin that the CSV export narrows to the same rows — a download that silently
 * disagrees with the screen it came from is worse than no download.
 */

let f: Fixtures;
let token: string;
let sequence = 0;

async function placeOrder(opts: {
  number: string;
  total: number;
  status?: 'PENDING' | 'PREPARING' | 'DELIVERED' | 'CANCELLED';
  customerId?: string;
  vendorId?: string;
  createdAt?: Date;
  currency?: string;
}) {
  sequence += 1;

  return db.order.create({
    data: {
      orderNumber: opts.number,
      subtotal: opts.total,
      tax: 0,
      deliveryFee: 0,
      total: opts.total,
      status: opts.status ?? 'PENDING',
      deliveryType: 'DELIVERY',
      ...(opts.currency ? { currency: opts.currency } : {}),
      createdAt: opts.createdAt ?? new Date(Date.now() - sequence * 60_000),
      vendorId: opts.vendorId ?? f.vendor.id,
      customerId: opts.customerId ?? f.customer.id,
    },
  });
}

function query(params: Record<string, string>) {
  return `/api/admin/orders?${new URLSearchParams(params).toString()}`;
}

async function list(params: Record<string, string> = {}) {
  const { status, body } = await readJson<{
    data: {
      orders: Array<{ orderNumber: string; total: number; status: string }>;
      pagination: { totalCount: number };
    };
  }>(await listOrders(makeRequest(query(params), { token }), undefined));

  expect(status).toBe(200);
  return body.data;
}

async function exportCsv(params: Record<string, string> = {}) {
  const response = await exportOrders(
    makeRequest(
      `/api/admin/orders/export?${new URLSearchParams(params).toString()}`,
      { token }
    ),
    undefined
  );
  expect(response.status).toBe(200);
  return { response, text: await response.text() };
}

beforeAll(async () => {
  await resetDatabase();
  f = await seedFixtures();
  token = await signTestToken(f.admin);
});

afterAll(disconnect);

beforeEach(async () => {
  await db.order.deleteMany({});
  await placeOrder({ number: 'ORD-1001', total: 50, status: 'PENDING' });
  await placeOrder({ number: 'ORD-1002', total: 150, status: 'DELIVERED' });
  await placeOrder({ number: 'ORD-1003', total: 25, status: 'PREPARING' });
  // Another vendor's order, which must never appear anywhere below.
  await placeOrder({
    number: 'RIVAL-1',
    total: 9999,
    vendorId: f.otherVendor.id,
    customerId: f.otherCustomer.id,
  });
});

describe('filtering orders', () => {
  it('returns every order for the vendor, and only theirs', async () => {
    const { orders, pagination } = await list();

    expect(pagination.totalCount).toBe(3);
    expect(orders.map(o => o.orderNumber)).not.toContain('RIVAL-1');
  });

  it('searches by order number', async () => {
    const { orders } = await list({ search: 'ORD-1002' });

    expect(orders).toHaveLength(1);
    expect(orders[0].orderNumber).toBe('ORD-1002');
  });

  it('searches by customer name, case-insensitively', async () => {
    const customer = await db.user.findUnique({ where: { id: f.customer.id } });
    const { orders } = await list({
      search: customer!.name.slice(0, 4).toUpperCase(),
    });

    expect(orders.length).toBeGreaterThan(0);
  });

  it('filters by status', async () => {
    const { orders } = await list({ status: 'DELIVERED' });

    expect(orders).toHaveLength(1);
    expect(orders[0].status).toBe('DELIVERED');
  });

  // `all` is the select's word for "no filter". Passed through to Prisma it
  // is not a valid enum member and the query 500s.
  it('treats "all" as no status filter', async () => {
    const { pagination } = await list({ status: 'all' });
    expect(pagination.totalCount).toBe(3);
  });

  it('ignores a status that is not a real one', async () => {
    const { pagination } = await list({ status: 'NONSENSE' });
    expect(pagination.totalCount).toBe(3);
  });

  it('sorts by total, both ways', async () => {
    const high = await list({ sortBy: 'total', sortOrder: 'desc' });
    expect(high.orders[0].orderNumber).toBe('ORD-1002');

    const low = await list({ sortBy: 'total', sortOrder: 'asc' });
    expect(low.orders[0].orderNumber).toBe('ORD-1003');
  });

  it('refuses to sort on a column that is not sortable', async () => {
    // Previously this reached Prisma as an unknown field and became a 500.
    const { pagination } = await list({ sortBy: 'passwordHash' });
    expect(pagination.totalCount).toBe(3);
  });

  it('combines a search with a status filter', async () => {
    const { orders } = await list({ search: 'ORD-100', status: 'PREPARING' });

    expect(orders).toHaveLength(1);
    expect(orders[0].orderNumber).toBe('ORD-1003');
  });
});

describe('exporting orders', () => {
  it('serves a downloadable CSV naming the vendor', async () => {
    const { response } = await exportCsv();

    expect(response.headers.get('content-type')).toContain('text/csv');
    expect(response.headers.get('content-disposition')).toContain('attachment');
    expect(response.headers.get('content-disposition')).toContain(
      f.vendor.subdomain
    );
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  // The whole point of sharing `buildOrderWhere`.
  it('narrows to exactly the rows the list returns', async () => {
    const filters = { search: 'ORD-100', status: 'PREPARING' };
    const { orders } = await list(filters);
    const { text } = await exportCsv(filters);

    const dataRows = text.trim().split('\r\n').slice(1);
    expect(dataRows).toHaveLength(orders.length);
    expect(dataRows[0]).toContain('ORD-1003');
    expect(text).not.toContain('ORD-1002');
  });

  it('never includes another vendor’s orders', async () => {
    const { text } = await exportCsv();

    expect(text).not.toContain('RIVAL-1');
    expect(text).not.toContain('9999');
  });

  it('ignores pagination — an export is the whole set', async () => {
    const { text } = await exportCsv({ page: '2', limit: '1' });
    const dataRows = text.trim().split('\r\n').slice(1);

    expect(dataRows).toHaveLength(3);
  });

  it('records the export, because it is a bulk read of personal data', async () => {
    await exportCsv();

    const entry = await db.auditLog.findFirst({
      where: { action: 'order.exported' },
      orderBy: { createdAt: 'desc' },
    });

    expect(entry).not.toBeNull();
    expect(entry?.actorId).toBe(f.admin.id);
  });

  it('still writes a header when nothing matches', async () => {
    const { text } = await exportCsv({ search: 'nothing-matches-this' });

    expect(text).toContain('Order number');
    expect(text.trim().split('\r\n')).toHaveLength(1);
  });
});

describe('the currency an order was placed in', () => {
  // `Order.currency` is a snapshot, like `Invoice.planAtIssue`. Reading the
  // vendor's CURRENT currency would relabel every past receipt the day a
  // vendor switches — a ₦18,000 order would start reading as GH₵18,000 in the
  // customer's own order history.
  it('reports each order’s own currency, not the vendor’s current one', async () => {
    await db.order.deleteMany({});
    await placeOrder({ number: 'OLD-1', total: 100, currency: 'NGN' });
    await placeOrder({ number: 'NEW-1', total: 200, currency: 'GHS' });

    // The vendor has since moved to something else entirely.
    await db.vendor.update({
      where: { id: f.vendor.id },
      data: { currency: 'USD' },
    });

    const { text } = await exportCsv();
    const rows = text.trim().split('\r\n').slice(1);

    const old = rows.find(r => r.startsWith('OLD-1'));
    const recent = rows.find(r => r.startsWith('NEW-1'));

    expect(old).toContain('NGN');
    expect(recent).toContain('GHS');
    expect(text).not.toContain('USD');

    await db.vendor.update({
      where: { id: f.vendor.id },
      data: { currency: 'CAD' },
    });
  });

  it('defaults to the platform default for a row that predates the column', async () => {
    await db.order.deleteMany({});
    await placeOrder({ number: 'LEGACY-1', total: 10 });

    const order = await db.order.findFirst({
      where: { orderNumber: 'LEGACY-1' },
    });
    expect(order?.currency).toBe('CAD');
  });
});
