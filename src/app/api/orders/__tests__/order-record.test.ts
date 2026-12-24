/**
 * @jest-environment node
 */

/**
 * An order is a record of what was agreed when it was placed.
 *
 * It used to point at the customer's address book and the vendor's menu, so
 * editing an address moved an order already in the kitchen, deleting it left
 * the driver with nothing, and renaming a dish rewrote old receipts.
 */

jest.mock('next/headers', () => ({
  headers: async () =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('@/test/request').currentTestHeaders(),
}));

// Outside a real request `after()` throws, so run its work straight away.
jest.mock('next/server', () => ({
  ...jest.requireActual('next/server'),
  after: (work: () => unknown) => void work(),
}));

const sendMail = jest.fn().mockResolvedValue({ error: null });
jest.mock('resend', () => ({
  Resend: class {
    emails = { send: (mail: unknown) => sendMail(mail) };
  },
}));

import { db } from '@/lib/db';
import { NotificationService } from '@/lib/notifications';
import { orderedDishName } from '@/lib/order-items';
import {
  resetDatabase,
  seedFixtures,
  disconnect,
  type Fixtures,
} from '@/test/db';
import { makeRequest, signTestToken, readJson } from '@/test/request';
import type { DashboardStats, Order } from '@/types';

import { GET as adminOrders } from '@/app/api/admin/orders/route';
import {
  GET as adminOrder,
  PATCH as changeOrder,
} from '@/app/api/admin/orders/[id]/route';
import { GET as dashboard } from '@/app/api/admin/dashboard/stats/route';
import { PATCH as changeDish } from '@/app/api/admin/menu/items/[id]/route';
import {
  DELETE as deleteAddress,
  PATCH as changeAddress,
} from '@/app/api/users/[id]/addresses/[addressId]/route';

import { GET as myOrders, POST } from '../route';

jest.setTimeout(30_000);

const PLACED_TO = {
  street: '1 Test Street',
  unit: null,
  city: 'Toronto',
  province: 'ON',
  postalCode: 'M5V3A8',
};

let f: Fixtures;
let customer: string;
let owner: string;
let orderId: string;

const byId = (id: string) => ({ params: Promise.resolve({ id }) });

async function ok<T>(response: Promise<Response>): Promise<T> {
  const { status, body } = await readJson<T>(await response);
  expect({ status, body }).toMatchObject({ status: 200 });
  return body;
}

beforeEach(async () => {
  process.env.RESEND_API_KEY = 'test-key';
  await resetDatabase();
  f = await seedFixtures();
  customer = await signTestToken(f.customer);
  owner = await signTestToken(f.admin);

  const placed = await ok<{ data: Order }>(
    POST(
      makeRequest('/api/orders', {
        method: 'POST',
        token: customer,
        body: {
          items: [
            {
              menuItemId: f.jollof.id,
              quantity: 2,
              customizations: [
                {
                  customizationId: f.jollof.pepperId,
                  optionIds: [f.jollof.hotId],
                },
              ],
            },
          ],
          deliveryType: 'DELIVERY',
          deliveryAddressId: f.address.id,
        },
      }),
      undefined
    )
  );
  orderId = placed.data.id;
  sendMail.mockClear();
});

afterAll(async () => {
  delete process.env.RESEND_API_KEY;
  await disconnect();
});

const addressPath = () =>
  `/api/users/${f.customer.id}/addresses/${f.address.id}`;

async function moveHouse() {
  await ok(
    changeAddress(
      makeRequest(addressPath(), {
        method: 'PATCH',
        token: customer,
        body: { street: '99 New Road', city: 'Ottawa' },
      }),
      undefined
    )
  );
}

async function removeAddress() {
  await ok(
    deleteAddress(
      makeRequest(addressPath(), { method: 'DELETE', token: customer }),
      undefined
    )
  );
}

async function renameDish() {
  await ok(
    changeDish(
      makeRequest(`/api/admin/menu/items/${f.jollof.id}`, {
        method: 'PATCH',
        token: owner,
        body: { name: 'Party Rice' },
      }),
      byId(f.jollof.id)
    )
  );
  const dish = await db.menuItem.findUnique({ where: { id: f.jollof.id } });
  expect(dish?.name).toBe('Party Rice');
}

/** The order as each screen that shows it receives it. */
async function everywhere(): Promise<Record<string, Order>> {
  const [detail, list, history] = await Promise.all([
    adminOrder(
      makeRequest(`/api/admin/orders/${orderId}`, { token: owner }),
      byId(orderId)
    ),
    adminOrders(makeRequest('/api/admin/orders', { token: owner }), undefined),
    myOrders(
      makeRequest('/api/orders', {
        token: customer,
        searchParams: { customerId: f.customer.id },
      }),
      undefined
    ),
  ]).then(answers =>
    Promise.all(
      answers.map(answer => ok<{ data: unknown }>(Promise.resolve(answer)))
    )
  );
  return {
    detail: detail.data as Order,
    list: (list.data as { orders: Order[] }).orders[0],
    history: (history.data as { orders: Order[] }).orders[0],
  };
}

it.each([
  ['edited', moveHouse],
  ['deleted', removeAddress],
])('keeps its address when the saved one is %s', async (_what, change) => {
  await change();

  for (const [screen, order] of Object.entries(await everywhere())) {
    expect({ screen, to: order.deliveryAddress }).toEqual({
      screen,
      to: expect.objectContaining(PLACED_TO),
    });
  }
});

it('keeps the dish name and the options when the dish is renamed', async () => {
  await renameDish();

  for (const [screen, order] of Object.entries(await everywhere())) {
    expect({ screen, dish: orderedDishName(order.items[0]) }).toEqual({
      screen,
      dish: 'Smokey Jollof Rice',
    });
    expect(order.items[0].customizations).toContain('Hot');
  }

  const { data } = await ok<{ data: DashboardStats }>(
    dashboard(
      makeRequest('/api/admin/dashboard/stats', { token: owner }),
      undefined
    )
  );
  const [recent] = data.recentOrders;
  expect(orderedDishName(recent.items[0])).toBe('Smokey Jollof Rice');
});

it('confirms by email what was ordered, and where it is going', async () => {
  await moveHouse();
  await renameDish();

  await NotificationService.sendOrderConfirmationNotification(orderId);

  expect(sendMail).toHaveBeenCalledTimes(1);
  const { html, text } = sendMail.mock.calls[0][0];
  for (const part of [html, text]) {
    expect(part).toContain('2x Smokey Jollof Rice (Pepper Level: Hot)');
    expect(part).toContain('1 Test Street, Toronto, ON, M5V3A8');
    expect(part).not.toMatch(/Party Rice|99 New Road/);
  }
});

// "Ready" told them to come and collect, because it asked whether the order
// still had an address rather than whether it was a delivery.
it('does not send a delivery customer to the counter', async () => {
  await db.order.update({
    where: { id: orderId },
    data: { status: 'PREPARING' },
  });
  await removeAddress();

  await ok(
    changeOrder(
      makeRequest(`/api/admin/orders/${orderId}`, {
        method: 'PATCH',
        token: owner,
        body: { status: 'READY' },
      }),
      byId(orderId)
    )
  );

  expect(sendMail).toHaveBeenCalledTimes(1);
  expect(sendMail.mock.calls[0][0].text).toContain('delivery driver');
});

it('stores no address for a pickup', async () => {
  const placed = await ok<{ data: Order }>(
    POST(
      makeRequest('/api/orders', {
        method: 'POST',
        token: customer,
        body: {
          items: [{ menuItemId: f.plantain.id, quantity: 1 }],
          deliveryType: 'PICKUP',
        },
      }),
      undefined
    )
  );
  expect(placed.data.deliveryAddress).toBeNull();
  expect(placed.data.items[0].dishName).toBe('Sweet Fried Plantain');
});
