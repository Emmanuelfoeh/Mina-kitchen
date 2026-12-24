/**
 * @jest-environment node
 */

jest.mock('next/headers', () => ({
  headers: async () =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('@/test/request').currentTestHeaders(),
}));

import type { ItemStatus } from '@prisma/client';

import { db } from '@/lib/db';
import {
  resetDatabase,
  seedFixtures,
  disconnect,
  type Fixtures,
} from '@/test/db';
import { makeRequest, readJson, signTestToken } from '@/test/request';
import type { MenuItem } from '@/types';

import { GET as related } from '../[slug]/related/route';
import { GET as dish } from '../[slug]/route';
import { GET as menu } from '../route';
import { POST as order } from '../../../orders/route';

jest.setTimeout(30_000);

let f: Fixtures;

beforeEach(async () => {
  await resetDatabase();
  f = await seedFixtures();
});

afterAll(disconnect);

const setStatus = (id: string, status: ItemStatus) =>
  db.menuItem.update({ where: { id }, data: { status } });

async function read<T>(
  handler: typeof menu,
  path: string
): Promise<{ status: number; data: T }> {
  const { status, body } = await readJson<{ data: T }>(
    await handler(makeRequest(path), undefined)
  );
  return { status, data: body.data };
}

async function orderPlantain(): Promise<number> {
  const response = await order(
    makeRequest('/api/orders', {
      method: 'POST',
      token: await signTestToken(f.customer),
      body: {
        items: [{ menuItemId: f.plantain.id, quantity: 1 }],
        deliveryType: 'PICKUP',
      },
    }),
    undefined
  );
  return response.status;
}

// The menu, the dish page and checkout each decided for themselves. "Low
// stock" left the menu and was refused at checkout, while its own page still
// offered it.
it.each<[ItemStatus, boolean]>([
  ['ACTIVE', true],
  ['LOW_STOCK', true],
  ['SOLD_OUT', false],
  ['INACTIVE', false],
])('%s: on the menu and orderable is %p', async (status, isOnSale) => {
  await setStatus(f.plantain.id, status);

  const onMenu = await read<MenuItem[]>(menu, '/api/menu/items');
  const besides = await read<MenuItem[]>(
    related,
    '/api/menu/items/smokey-jollof-rice/related'
  );
  for (const { data } of [onMenu, besides]) {
    const found = data.find(({ id }) => id === f.plantain.id);
    expect(found?.status).toBe(isOnSale ? status : undefined);
  }

  expect(await orderPlantain()).toBe(isOnSale ? 200 : 400);
});

it('says a dish is sold out in the words the storefront reads', async () => {
  await setStatus(f.plantain.id, 'SOLD_OUT');

  const { data } = await read<MenuItem>(
    dish,
    '/api/menu/items/sweet-fried-plantain'
  );

  expect(data.status).toBe('SOLD_OUT');
});
