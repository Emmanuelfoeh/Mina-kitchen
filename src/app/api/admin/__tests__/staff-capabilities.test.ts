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

import {
  GET as listItems,
  POST as createItem,
} from '@/app/api/admin/menu/items/route';
import { PATCH as patchItem } from '@/app/api/admin/menu/items/[id]/route';
import { PATCH as patchOrder } from '@/app/api/admin/orders/[id]/route';
import { GET as listInvitations } from '@/app/api/admin/staff/invitations/route';
import { PATCH as patchSettings } from '@/app/api/admin/vendor/route';

jest.setTimeout(30_000);

let f: Fixtures;
let staffToken: string;
let ownerToken: string;
let customerToken: string;

beforeEach(async () => {
  await resetDatabase();
  f = await seedFixtures();
  staffToken = await signTestToken(f.staff);
  ownerToken = await signTestToken(f.admin);
  customerToken = await signTestToken(f.customer);
});

afterAll(disconnect);

const itemParams = (id: string) => ({ params: Promise.resolve({ id }) });

describe('what floor staff can do', () => {
  it('reads the menu', async () => {
    const response = await listItems(
      makeRequest('/api/admin/menu/items', { token: staffToken }),
      undefined
    );
    expect(response.status).toBe(200);
  });

  it('moves an order through the kitchen', async () => {
    const order = await db.order.create({
      data: {
        orderNumber: 'MK-STAFF-1',
        subtotal: 18,
        tax: 2,
        deliveryFee: 0,
        total: 20,
        status: 'PENDING',
        deliveryType: 'PICKUP',
        vendorId: f.vendor.id,
        customerId: f.customer.id,
      },
    });

    const { status } = await readJson(
      await patchOrder(
        makeRequest(`/api/admin/orders/${order.id}`, {
          method: 'PATCH',
          token: staffToken,
          body: { status: 'CONFIRMED' },
        }),
        undefined
      )
    );

    expect(status).toBe(200);
  });

  it('marks a dish sold out', async () => {
    const { status } = await readJson(
      await patchItem(
        makeRequest(`/api/admin/menu/items/${f.jollof.id}`, {
          method: 'PATCH',
          token: staffToken,
          body: { status: 'SOLD_OUT' },
        }),
        itemParams(f.jollof.id)
      )
    );

    expect(status).toBe(200);
    const item = await db.menuItem.findUnique({ where: { id: f.jollof.id } });
    expect(item?.status).toBe('SOLD_OUT');
  });
});

describe('what floor staff cannot do', () => {
  it('cannot reprice a dish, and is told so rather than ignored', async () => {
    const before = await db.menuItem.findUnique({
      where: { id: f.jollof.id },
    });

    const { status, body } = await readJson<{
      error: string;
      fields: string[];
    }>(
      await patchItem(
        makeRequest(`/api/admin/menu/items/${f.jollof.id}`, {
          method: 'PATCH',
          token: staffToken,
          body: { basePrice: 1 },
        }),
        itemParams(f.jollof.id)
      )
    );

    expect(status).toBe(403);
    expect(body.fields).toContain('basePrice');

    const after = await db.menuItem.findUnique({ where: { id: f.jollof.id } });
    expect(Number(after?.basePrice)).toBe(Number(before?.basePrice));
  });

  it('cannot add a dish', async () => {
    const { status } = await readJson(
      await createItem(
        makeRequest('/api/admin/menu/items', {
          method: 'POST',
          token: staffToken,
          body: {
            name: 'Contraband',
            description: 'x',
            basePrice: 5,
            categoryId: 'whatever',
            status: 'ACTIVE',
          },
        }),
        undefined
      )
    );

    expect(status).toBe(403);
  });

  it('cannot change the storefront branding', async () => {
    const { status, body } = await readJson<{ missing: string[] }>(
      await patchSettings(
        makeRequest('/api/admin/vendor', {
          method: 'PATCH',
          token: staffToken,
          body: { name: 'Renamed by staff' },
        }),
        undefined
      )
    );

    expect(status).toBe(403);
    expect(body.missing).toContain('settings:write');

    const vendor = await db.vendor.findUnique({ where: { id: f.vendor.id } });
    expect(vendor?.name).toBe('Test Kitchen');
  });

  it('cannot manage staff', async () => {
    const response = await listInvitations(
      makeRequest('/api/admin/staff/invitations', { token: staffToken }),
      undefined
    );
    expect(response.status).toBe(403);
  });
});

describe('the owner and the diner', () => {
  it('lets the owner do what staff cannot', async () => {
    const { status } = await readJson(
      await patchSettings(
        makeRequest('/api/admin/vendor', {
          method: 'PATCH',
          token: ownerToken,
          body: { name: 'Renamed by owner' },
        }),
        undefined
      )
    );
    expect(status).toBe(200);
  });

  it('keeps a diner out of the admin entirely', async () => {
    const response = await listItems(
      makeRequest('/api/admin/menu/items', { token: customerToken }),
      undefined
    );
    expect(response.status).toBe(403);
  });
});
