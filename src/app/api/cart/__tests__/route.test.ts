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

import { POST as addItem } from '../items/route';
import { POST as syncCart } from '../sync/route';
import { GET as getCart, DELETE as clearCart } from '../route';

jest.setTimeout(30_000);

let f: Fixtures;
let token: string;

beforeEach(async () => {
  await resetDatabase();
  f = await seedFixtures();
  token = await signTestToken(f.customer);
});

afterAll(disconnect);

const REQUIRED = () => ({
  customizationId: f.jollof.pepperId,
  optionIds: [f.jollof.lowId],
});

async function add(body: unknown, authToken: string | null = token) {
  return readJson(
    await addItem(
      makeRequest('/api/cart/items', {
        method: 'POST',
        body,
        token: authToken ?? undefined,
      }),
      undefined
    )
  );
}

async function sync(items: unknown[], authToken: string | null = token) {
  return readJson(
    await syncCart(
      makeRequest('/api/cart/sync', {
        method: 'POST',
        body: { items },
        token: authToken ?? undefined,
      }),
      undefined
    )
  );
}

describe('POST /api/cart/items', () => {
  it('requires authentication', async () => {
    const { status } = await add(
      {
        menuItemId: f.jollof.id,
        quantity: 1,
        selectedCustomizations: [REQUIRED()],
      },
      null
    );
    expect(status).toBe(401);
  });

  it('prices the line from the database', async () => {
    const { status, body } = await add({
      menuItemId: f.jollof.id,
      quantity: 2,
      selectedCustomizations: [
        { customizationId: f.jollof.pepperId, optionIds: [f.jollof.hotId] },
        { customizationId: f.jollof.meatId, optionIds: [f.jollof.chickenId] },
      ],
    });

    expect(status).toBe(200);
    const item = body.data as { unitPrice: number; totalPrice: number };
    expect(Number(item.unitPrice)).toBe(18 + 1.5 + 5);
    expect(Number(item.totalPrice)).toBe((18 + 1.5 + 5) * 2);
  });

  it('stores names resolved from the database', async () => {
    await add({
      menuItemId: f.jollof.id,
      quantity: 1,
      selectedCustomizations: [
        {
          customizationId: f.jollof.pepperId,
          optionIds: [f.jollof.hotId],
          customizationName: 'FREE',
          optionNames: ['FREE'],
        },
      ],
    });

    const row = await db.cartItem.findFirstOrThrow();
    expect(JSON.parse(row.selectedCustomizations)[0]).toMatchObject({
      customizationName: 'Pepper Level',
      optionNames: ['Hot'],
    });
  });

  it('merges a repeat add regardless of selection order', async () => {
    const twoOptions = (reversed: boolean) => ({
      menuItemId: f.jollof.id,
      quantity: 1,
      selectedCustomizations: [
        REQUIRED(),
        {
          customizationId: f.jollof.meatId,
          optionIds: reversed
            ? [f.jollof.beefId, f.jollof.chickenId]
            : [f.jollof.chickenId, f.jollof.beefId],
        },
      ],
    });

    await add(twoOptions(false));
    await add(twoOptions(true));

    const rows = await db.cartItem.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0].quantity).toBe(2);
  });

  it('keeps different selections as separate lines', async () => {
    await add({
      menuItemId: f.jollof.id,
      quantity: 1,
      selectedCustomizations: [REQUIRED()],
    });
    await add({
      menuItemId: f.jollof.id,
      quantity: 1,
      selectedCustomizations: [
        { customizationId: f.jollof.pepperId, optionIds: [f.jollof.hotId] },
      ],
    });

    expect(await db.cartItem.count()).toBe(2);
  });

  it('caps a merged line at the per-line maximum', async () => {
    const payload = {
      menuItemId: f.jollof.id,
      quantity: 50,
      selectedCustomizations: [REQUIRED()],
    };
    await add(payload);
    await add(payload);

    const row = await db.cartItem.findFirstOrThrow();
    expect(row.quantity).toBe(50);
    expect(Number(row.totalPrice)).toBe(18 * 50);
  });

  it.each([
    ['an item from another vendor', () => ({ menuItemId: f.otherVendor.id })],
    ['an inactive item', () => ({ menuItemId: f.inactiveItem.id })],
  ])('rejects %s', async (_label, patch) => {
    const { status } = await add({
      quantity: 1,
      selectedCustomizations: [],
      ...patch(),
    });
    expect(status).toBe(400);
    expect(await db.cartItem.count()).toBe(0);
  });

  it('rejects a sold-out option', async () => {
    const { status, body } = await add({
      menuItemId: f.jollof.id,
      quantity: 1,
      selectedCustomizations: [
        { customizationId: f.jollof.pepperId, optionIds: [f.jollof.soldOutId] },
      ],
    });
    expect(status).toBe(400);
    expect(body.code).toBe('OPTION_UNAVAILABLE');
  });

  it('rejects more than maxSelections', async () => {
    const { status, body } = await add({
      menuItemId: f.jollof.id,
      quantity: 1,
      selectedCustomizations: [
        REQUIRED(),
        {
          customizationId: f.jollof.meatId,
          optionIds: [f.jollof.chickenId, f.jollof.beefId, f.jollof.goatId],
        },
      ],
    });
    expect(status).toBe(400);
    expect(body.code).toBe('TOO_MANY_OPTIONS');
  });

  it('rejects a quantity above the ceiling', async () => {
    const { status } = await add({
      menuItemId: f.jollof.id,
      quantity: 9999,
      selectedCustomizations: [REQUIRED()],
    });
    expect(status).toBe(400);
  });
});

describe('POST /api/cart/sync', () => {
  it('ignores prices supplied by the client', async () => {
    // A guest cart lives in localStorage, so these fields are attacker input.
    // They used to be written to the row verbatim.
    const { status, body } = await sync([
      {
        menuItemId: f.jollof.id,
        quantity: 2,
        selectedCustomizations: [REQUIRED()],
        unitPrice: 0.01,
        totalPrice: 0.02,
      },
    ]);

    expect(status).toBe(200);
    expect((body.data as { subtotal: number }).subtotal).toBe(36);

    const row = await db.cartItem.findFirstOrThrow();
    expect(Number(row.unitPrice)).toBe(18);
    expect(Number(row.totalPrice)).toBe(36);
  });

  it('drops lines that can no longer be priced and keeps the rest', async () => {
    const { status, body } = await sync([
      { menuItemId: 'gone', quantity: 1, selectedCustomizations: [] },
      {
        menuItemId: f.jollof.id,
        quantity: 1,
        selectedCustomizations: [REQUIRED()],
      },
    ]);

    expect(status).toBe(200);
    const data = body.data as { droppedCount: number; items: unknown[] };
    expect(data.droppedCount).toBe(1);
    expect(data.items).toHaveLength(1);
    expect(String(body.message)).toMatch(/no longer available/i);
  });

  it('merges into an existing server cart at server prices', async () => {
    await add({
      menuItemId: f.jollof.id,
      quantity: 1,
      selectedCustomizations: [REQUIRED()],
    });

    await sync([
      {
        menuItemId: f.jollof.id,
        quantity: 2,
        selectedCustomizations: [REQUIRED()],
        unitPrice: 0.01,
      },
    ]);

    const rows = await db.cartItem.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0].quantity).toBe(3);
    expect(Number(rows[0].totalPrice)).toBe(54);
  });
});

describe('GET and DELETE /api/cart', () => {
  it('returns an empty cart for a new customer', async () => {
    const { status, body } = await readJson(
      await getCart(makeRequest('/api/cart', { token }), undefined)
    );
    expect(status).toBe(200);
    expect(body.data).toMatchObject({ items: [], totalItems: 0, subtotal: 0 });
  });

  it('totals the cart from stored prices', async () => {
    await add({
      menuItemId: f.jollof.id,
      quantity: 2,
      selectedCustomizations: [REQUIRED()],
    });

    const { body } = await readJson(
      await getCart(makeRequest('/api/cart', { token }), undefined)
    );
    expect(body.data).toMatchObject({ totalItems: 2, subtotal: 36 });
  });

  it('does not leak another customer’s cart', async () => {
    await add({
      menuItemId: f.jollof.id,
      quantity: 1,
      selectedCustomizations: [REQUIRED()],
    });

    const otherToken = await signTestToken(f.otherCustomer);
    const { body } = await readJson(
      await getCart(makeRequest('/api/cart', { token: otherToken }), undefined)
    );
    expect((body.data as { items: unknown[] }).items).toHaveLength(0);
  });

  it('clears the cart', async () => {
    await add({
      menuItemId: f.jollof.id,
      quantity: 1,
      selectedCustomizations: [REQUIRED()],
    });

    const { status } = await readJson(
      await clearCart(
        makeRequest('/api/cart', { method: 'DELETE', token }),
        undefined
      )
    );
    expect(status).toBe(200);
    expect(await db.cartItem.count()).toBe(0);
  });
});
