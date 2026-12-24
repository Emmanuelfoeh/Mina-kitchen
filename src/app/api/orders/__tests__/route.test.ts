/**
 * @jest-environment node
 */

// getCurrentVendorId reads next/headers, which needs Next's request context.
// Calling a handler directly has none, so serve the headers makeRequest built —
// the same ones middleware would have set.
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

import { POST, GET } from '../route';

jest.setTimeout(30_000);

let f: Fixtures;
let customerToken: string;
let otherToken: string;
let adminToken: string;

beforeEach(async () => {
  await resetDatabase();
  f = await seedFixtures();
  customerToken = await signTestToken(f.customer);
  otherToken = await signTestToken(f.otherCustomer);
  adminToken = await signTestToken(f.admin);
});

afterAll(disconnect);

const REQUIRED = (f: Fixtures) => ({
  customizationId: f.jollof.pepperId,
  optionIds: [f.jollof.lowId],
});

/** The payload the checkout UI actually sends. */
function checkoutPayload(f: Fixtures, overrides: Record<string, unknown> = {}) {
  return {
    items: [
      { menuItemId: f.jollof.id, quantity: 1, customizations: [REQUIRED(f)] },
    ],
    deliveryType: 'DELIVERY',
    deliveryAddressId: f.address.id,
    ...overrides,
  };
}

/** Pass `null` as the token for an anonymous request. */
async function placeOrder(body: unknown, token: string | null = customerToken) {
  return readJson(
    await POST(
      makeRequest('/api/orders', {
        method: 'POST',
        body,
        token: token ?? undefined,
      }),
      undefined
    )
  );
}

describe('POST /api/orders — the contract the UI sends', () => {
  it('accepts the checkout payload', async () => {
    // This is the F1 regression guard: the shipped UI payload used to be
    // rejected by the schema, so no order could be placed at all.
    const { status, body } = await placeOrder(checkoutPayload(f));

    expect(status).toBe(200);
    expect(body.success).toBe(true);
  });

  it('rejects a payload with no items', async () => {
    const { status } = await placeOrder(checkoutPayload(f, { items: [] }));
    expect(status).toBe(400);
  });

  it('requires authentication', async () => {
    const { status } = await placeOrder(checkoutPayload(f), null);
    expect(status).toBe(401);
    expect(await db.order.count()).toBe(0);
  });

  it('requires a delivery address for a delivery order', async () => {
    const { status, body } = await placeOrder(
      checkoutPayload(f, { deliveryAddressId: undefined })
    );
    expect(status).toBe(400);
    expect(String(body.error)).toMatch(/address/i);
  });

  it('rejects an address belonging to another customer', async () => {
    const { status } = await placeOrder(checkoutPayload(f), otherToken);
    expect(status).toBe(404);
  });

  it('rejects a scheduled time in the past', async () => {
    const { status, body } = await placeOrder(
      checkoutPayload(f, { scheduledFor: '2020-01-01T00:00:00.000Z' })
    );
    expect(status).toBe(400);
    expect(String(body.error)).toMatch(/future/i);
  });
});

describe('POST /api/orders — the server owns every price', () => {
  it('prices from the database, ignoring prices in the body', async () => {
    // The old route trusted these fields outright.
    const { status } = await placeOrder(
      checkoutPayload(f, {
        items: [
          {
            menuItemId: f.jollof.id,
            quantity: 2,
            customizations: [REQUIRED(f)],
            unitPrice: 0.01,
            totalPrice: 0.02,
          },
        ],
        subtotal: 0.02,
        tax: 0,
        deliveryFee: 0,
        total: 0.02,
      })
    );

    expect(status).toBe(200);

    const order = await db.order.findFirstOrThrow({ include: { items: true } });
    expect(Number(order.items[0].unitPrice)).toBe(18);
    expect(Number(order.subtotal)).toBe(36);
    expect(Number(order.total)).toBe(36 + 4.68 + 5.99);
  });

  it('charges for selected options', async () => {
    await placeOrder(
      checkoutPayload(f, {
        items: [
          {
            menuItemId: f.jollof.id,
            quantity: 1,
            customizations: [
              {
                customizationId: f.jollof.pepperId,
                optionIds: [f.jollof.hotId],
              },
              {
                customizationId: f.jollof.meatId,
                optionIds: [f.jollof.chickenId, f.jollof.beefId],
              },
            ],
          },
        ],
      })
    );

    const order = await db.order.findFirstOrThrow({ include: { items: true } });
    expect(Number(order.items[0].unitPrice)).toBe(18 + 1.5 + 5 + 6);
  });

  it('charges no delivery fee on pickup', async () => {
    await placeOrder(
      checkoutPayload(f, {
        deliveryType: 'PICKUP',
        deliveryAddressId: undefined,
      })
    );

    const order = await db.order.findFirstOrThrow();
    expect(Number(order.deliveryFee)).toBe(0);
    expect(Number(order.total)).toBe(18 + 2.34);
  });

  it('always bills the authenticated user, whatever customerId is sent', async () => {
    // customerId is no longer part of the schema, so this is inert input.
    await placeOrder(checkoutPayload(f, { customerId: f.otherCustomer.id }));

    const order = await db.order.findFirstOrThrow();
    expect(order.customerId).toBe(f.customer.id);
  });

  it.each([
    [
      'an item from another vendor',
      (f: Fixtures) => ({ menuItemId: f.otherVendor.id }),
    ],
    ['an inactive item', (f: Fixtures) => ({ menuItemId: f.inactiveItem.id })],
  ])('rejects %s', async (_label, patch) => {
    const { status } = await placeOrder(
      checkoutPayload(f, {
        items: [{ quantity: 1, customizations: [], ...patch(f) }],
      })
    );
    expect(status).toBe(400);
    expect(await db.order.count()).toBe(0);
  });

  it('rejects an option belonging to a different menu item', async () => {
    const { status, body } = await placeOrder(
      checkoutPayload(f, {
        items: [
          {
            menuItemId: f.jollof.id,
            quantity: 1,
            customizations: [
              REQUIRED(f),
              {
                customizationId: f.plantain.portionId,
                optionIds: [f.plantain.largeId],
              },
            ],
          },
        ],
      })
    );
    expect(status).toBe(400);
    expect(body.code).toBe('UNKNOWN_CUSTOMIZATION');
  });

  it('rejects a sold-out option', async () => {
    const { status, body } = await placeOrder(
      checkoutPayload(f, {
        items: [
          {
            menuItemId: f.jollof.id,
            quantity: 1,
            customizations: [
              {
                customizationId: f.jollof.pepperId,
                optionIds: [f.jollof.soldOutId],
              },
            ],
          },
        ],
      })
    );
    expect(status).toBe(400);
    expect(body.code).toBe('OPTION_UNAVAILABLE');
  });

  it('rejects a missing required customization', async () => {
    const { status, body } = await placeOrder(
      checkoutPayload(f, {
        items: [{ menuItemId: f.jollof.id, quantity: 1, customizations: [] }],
      })
    );
    expect(status).toBe(400);
    expect(body.code).toBe('MISSING_REQUIRED');
  });
});

describe('POST /api/orders — order and cart consistency', () => {
  it('empties the cart on success', async () => {
    const cart = await db.cart.create({
      data: { userId: f.customer.id, vendorId: f.vendor.id },
    });
    await db.cartItem.create({
      data: {
        cartId: cart.id,
        menuItemId: f.jollof.id,
        quantity: 1,
        unitPrice: 18,
        totalPrice: 18,
        selectedCustomizations: '[]',
      },
    });

    await placeOrder(checkoutPayload(f));

    expect(await db.cartItem.count()).toBe(0);
  });

  it('leaves the cart intact when the order is rejected', async () => {
    const cart = await db.cart.create({
      data: { userId: f.customer.id, vendorId: f.vendor.id },
    });
    await db.cartItem.create({
      data: {
        cartId: cart.id,
        menuItemId: f.jollof.id,
        quantity: 1,
        unitPrice: 18,
        totalPrice: 18,
        selectedCustomizations: '[]',
      },
    });

    const { status } = await placeOrder(
      checkoutPayload(f, {
        items: [{ menuItemId: f.jollof.id, quantity: 1, customizations: [] }],
      })
    );

    expect(status).toBe(400);
    expect(await db.cartItem.count()).toBe(1);
  });

  it('stores server-resolved option names, not names from the request', async () => {
    await placeOrder(
      checkoutPayload(f, {
        items: [
          {
            menuItemId: f.jollof.id,
            quantity: 1,
            customizations: [
              {
                customizationId: f.jollof.pepperId,
                optionIds: [f.jollof.hotId],
                customizationName: 'FREE',
                optionNames: ['FREE'],
              },
            ],
          },
        ],
      })
    );

    const item = await db.orderItem.findFirstOrThrow();
    expect(JSON.parse(item.customizations)[0]).toMatchObject({
      customizationName: 'Pepper Level',
      optionNames: ['Hot'],
    });
  });

  it('gives concurrent orders distinct order numbers', async () => {
    const results = await Promise.all(
      Array.from({ length: 5 }, () => placeOrder(checkoutPayload(f)))
    );

    expect(results.every(r => r.status === 200)).toBe(true);
    const numbers = (await db.order.findMany()).map(o => o.orderNumber);
    expect(new Set(numbers).size).toBe(5);
  });
});

describe('POST /api/orders — the same checkout sent twice', () => {
  const KEY = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
  const checkout = (overrides = {}) =>
    checkoutPayload(f, { checkoutKey: KEY, ...overrides });

  it('answers a repeat with the first order', async () => {
    const first = await placeOrder(checkout());
    // The dish sells out in between, which must not hide the order.
    await db.menuItem.update({
      where: { id: f.jollof.id },
      data: { status: 'SOLD_OUT' },
    });
    const second = await placeOrder(checkout());

    expect([first.status, second.status]).toEqual([200, 200]);
    expect(first.body.data).toMatchObject({ alreadyPlaced: false });
    expect(second.body.data).toMatchObject({
      id: (first.body.data as { id: string }).id,
      alreadyPlaced: true,
    });
    expect(await db.order.count()).toBe(1);
    expect(await db.usageCounter.findFirstOrThrow()).toMatchObject({
      count: 1,
    });
  });

  it('makes one order when both arrive at once', async () => {
    const answers = await Promise.all(
      Array.from({ length: 5 }, () => placeOrder(checkout()))
    );

    expect(answers.map(answer => answer.status)).toEqual(Array(5).fill(200));
    expect(
      new Set(answers.map(({ body }) => (body.data as { id: string }).id)).size
    ).toBe(1);
    expect(await db.order.count()).toBe(1);
    expect(await db.usageCounter.findFirstOrThrow()).toMatchObject({
      count: 1,
    });
  });

  it('takes a second order from a new checkout', async () => {
    await placeOrder(checkout());
    const { body } = await placeOrder(checkout({ checkoutKey: `${KEY}2` }));
    expect(body.data).toMatchObject({ alreadyPlaced: false });
    expect(await db.order.count()).toBe(2);
  });

  it('does not hand one customer another’s order', async () => {
    await placeOrder(checkout());
    const { body } = await placeOrder(
      checkout({ deliveryType: 'PICKUP', deliveryAddressId: undefined }),
      otherToken
    );
    expect(body.data).toMatchObject({
      alreadyPlaced: false,
      customerId: f.otherCustomer.id,
    });
  });
});

describe('GET /api/orders', () => {
  async function anOrder() {
    await placeOrder(checkoutPayload(f));
    return db.order.findFirstOrThrow();
  }

  async function fetchOrder(orderId: string, token?: string) {
    return readJson(
      await GET(
        makeRequest('/api/orders', { searchParams: { orderId }, token }),
        undefined
      )
    );
  }

  it('refuses an anonymous read', async () => {
    const order = await anOrder();
    expect((await fetchOrder(order.id)).status).toBe(401);
  });

  it('lets the owner read their order', async () => {
    const order = await anOrder();
    const { status, body } = await fetchOrder(order.id, customerToken);
    expect(status).toBe(200);
    expect((body.data as { id: string }).id).toBe(order.id);
  });

  it('hides the order from another customer', async () => {
    const order = await anOrder();
    expect((await fetchOrder(order.id, otherToken)).status).toBe(404);
  });

  it('lets an admin read any order', async () => {
    const order = await anOrder();
    expect((await fetchOrder(order.id, adminToken)).status).toBe(200);
  });

  it('lets floor staff read any order, as the admin queue does', async () => {
    const order = await anOrder();
    const staffToken = await signTestToken(f.staff);
    expect((await fetchOrder(order.id, staffToken)).status).toBe(200);
  });

  it('does not distinguish a missing order from a forbidden one', async () => {
    const order = await anOrder();
    const forbidden = await fetchOrder(order.id, otherToken);
    const missing = await fetchOrder('cmissingmissingmissing', otherToken);
    expect(forbidden.status).toBe(missing.status);
    expect(forbidden.body.error).toBe(missing.body.error);
  });
});
