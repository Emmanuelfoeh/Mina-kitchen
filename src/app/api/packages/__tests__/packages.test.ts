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
  disconnect,
  resetDatabase,
  seedFixtures,
  type Fixtures,
} from '@/test/db';
import { makeRequest, readJson } from '@/test/request';
import type { Package } from '@/types';

import { GET as list } from '../route';
import { GET as bySlug } from '../slug/[slug]/route';

jest.setTimeout(30_000);

let f: Fixtures;

beforeEach(async () => {
  await resetDatabase();
  f = await seedFixtures();
});
afterAll(disconnect);

const sell = (name: string, slug: string | null, vendorId = f.vendor.id) =>
  db.package.create({
    data: {
      vendorId,
      name,
      slug,
      description: name,
      type: 'WEEKLY',
      price: 40,
      features: '["Feeds four"]',
      includedItems: {
        create: {
          menuItemId: f.plantain.id,
          quantity: 2,
          includedCustomizations: '[]',
        },
      },
    },
  });

/** The answer's `data`, as the browser would read it. */
const read = async (response: Response) => {
  const { status, body } = await readJson(response);
  return { status, data: body.data as Package & Package[] };
};

const open = async (slug: string) =>
  read(
    await bySlug(makeRequest(`/api/packages/slug/${slug}`), {
      params: Promise.resolve({ slug }),
    })
  );

describe("a restaurant's packages", () => {
  it('are listed without another restaurant’s', async () => {
    await sell('Family Box', 'family-box');
    await sell('Not Ours', 'not-ours', f.otherVendor.id);

    const { data } = await read(
      await list(makeRequest('/api/packages'), undefined)
    );

    expect(data).toHaveLength(1);
    expect(data[0]).toMatchObject({
      name: 'Family Box',
      type: 'weekly',
      price: 40,
      image: '',
      features: ['Feeds four'],
      includedItems: [
        { menuItemId: f.plantain.id, quantity: 2, includedCustomizations: [] },
      ],
    });
  });

  it('open by slug, with the dishes in them', async () => {
    await sell('Family Box', 'family-box');

    const { status, data } = await open('family-box');

    expect(status).toBe(200);
    expect(data.includedItems[0]).toMatchObject({
      menuItem: { id: f.plantain.id, basePrice: 6.5 },
    });
  });

  it('open by name when they were saved without a slug', async () => {
    await sell('Old Family Box', null);

    expect((await open('old-family-box')).data).toMatchObject({
      name: 'Old Family Box',
      slug: 'old-family-box',
    });
  });

  it('are not found when off sale, or sold by another restaurant', async () => {
    const { id } = await sell('Family Box', 'family-box');
    await sell('Not Ours', 'not-ours', f.otherVendor.id);
    await db.package.update({ where: { id }, data: { isActive: false } });

    expect((await open('family-box')).status).toBe(404);
    expect((await open('not-ours')).status).toBe(404);
  });
});
