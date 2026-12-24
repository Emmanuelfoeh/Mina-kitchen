/**
 * @jest-environment node
 */

jest.mock('next/headers', () => ({
  headers: async () =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('@/test/request').currentTestHeaders(),
}));

import { db } from '@/lib/db';
import { generateUniqueSlug } from '@/lib/slug';
import {
  resetDatabase,
  seedFixtures,
  disconnect,
  type Fixtures,
} from '@/test/db';
import { makeRequest, readJson } from '@/test/request';

import { GET as listItems } from '../items/route';
import { GET as getItem } from '../items/[slug]/route';

jest.setTimeout(30_000);

let f: Fixtures;

beforeEach(async () => {
  await resetDatabase();
  f = await seedFixtures();
});

afterAll(disconnect);

async function fetchItem(slug: string) {
  return readJson(
    await getItem(makeRequest(`/api/menu/items/${slug}`), undefined)
  );
}

describe('GET /api/menu/items/[slug]', () => {
  it('resolves an item whose name contains an ampersand', async () => {
    // The regression this whole PR exists for: slugs used to be reversed by
    // swapping hyphens for spaces, which cannot restore a stripped '&'.
    await db.menuItem.create({
      data: {
        name: 'Egusi Soup & Yam',
        slug: 'egusi-soup-yam',
        description: 'Rich melon seed soup',
        basePrice: 22,
        image: '/x.png',
        tags: '[]',
        vendorId: f.vendor.id,
        categoryId: (await db.menuCategory.findFirstOrThrow()).id,
      },
    });

    const { status, body } = await fetchItem('egusi-soup-yam');
    expect(status).toBe(200);
    expect((body.data as { name: string }).name).toBe('Egusi Soup & Yam');
  });

  it('resolves a plain item and returns the stored slug', async () => {
    const { status, body } = await fetchItem('smokey-jollof-rice');
    expect(status).toBe(200);
    expect(body.data).toMatchObject({
      name: 'Smokey Jollof Rice',
      slug: 'smokey-jollof-rice',
    });
  });

  it('404s an unknown slug', async () => {
    expect((await fetchItem('no-such-dish')).status).toBe(404);
  });

  it('does not serve an item from another vendor', async () => {
    const category = await db.menuCategory.create({
      data: { name: 'Rival', description: 'x', vendorId: f.otherVendor.id },
    });
    await db.menuItem.create({
      data: {
        name: 'Rival Dish',
        slug: 'rival-dish',
        description: 'Not ours',
        basePrice: 5,
        image: '/x.png',
        tags: '[]',
        vendorId: f.otherVendor.id,
        categoryId: category.id,
      },
    });

    expect((await fetchItem('rival-dish')).status).toBe(404);
  });

  it('keeps the URL working after a rename', async () => {
    await db.menuItem.update({
      where: { id: f.jollof.id },
      data: { name: 'Renamed Jollof' },
    });

    const { status, body } = await fetchItem('smokey-jollof-rice');
    expect(status).toBe(200);
    expect((body.data as { name: string }).name).toBe('Renamed Jollof');
  });

  it('still resolves a legacy name-derived URL', async () => {
    // Fallback for links minted before slugs were stored.
    await db.menuItem.update({
      where: { id: f.jollof.id },
      data: { slug: 'something-else-entirely' },
    });

    expect((await fetchItem('smokey-jollof-rice')).status).toBe(200);
  });
});

describe('GET /api/menu/items', () => {
  it('returns the stored slug for every item', async () => {
    const { body } = await readJson(
      await listItems(makeRequest('/api/menu/items'), undefined)
    );
    const items = body.data as Array<{ name: string; slug: string }>;

    expect(items.length).toBeGreaterThan(0);
    for (const item of items) {
      expect(item.slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    }
    expect(items.find(i => i.name === 'Smokey Jollof Rice')?.slug).toBe(
      'smokey-jollof-rice'
    );
  });

  it('every listed item is reachable at its own slug', async () => {
    const { body } = await readJson(
      await listItems(makeRequest('/api/menu/items'), undefined)
    );
    const items = body.data as Array<{ slug: string }>;

    for (const item of items) {
      expect((await fetchItem(item.slug)).status).toBe(200);
    }
  });
});

describe('generateUniqueSlug', () => {
  it('suffixes on collision within a vendor', async () => {
    const first = await generateUniqueSlug({
      model: 'menuItem',
      name: 'Smokey Jollof Rice', // already taken by the fixture
      vendorId: f.vendor.id,
    });
    expect(first).toBe('smokey-jollof-rice-2');
  });

  it('does not collide across vendors', async () => {
    const slug = await generateUniqueSlug({
      model: 'menuItem',
      name: 'Smokey Jollof Rice',
      vendorId: f.otherVendor.id,
    });
    expect(slug).toBe('smokey-jollof-rice');
  });

  it('lets a record keep its own slug when updating', async () => {
    const slug = await generateUniqueSlug({
      model: 'menuItem',
      name: 'Smokey Jollof Rice',
      vendorId: f.vendor.id,
      excludeId: f.jollof.id,
    });
    expect(slug).toBe('smokey-jollof-rice');
  });

  it('keeps counting past an existing suffix', async () => {
    const category = await db.menuCategory.findFirstOrThrow();
    await db.menuItem.create({
      data: {
        name: 'Smokey Jollof Rice Two',
        slug: 'smokey-jollof-rice-2',
        description: 'x',
        basePrice: 1,
        image: '/x.png',
        tags: '[]',
        vendorId: f.vendor.id,
        categoryId: category.id,
      },
    });

    const slug = await generateUniqueSlug({
      model: 'menuItem',
      name: 'Smokey Jollof Rice',
      vendorId: f.vendor.id,
    });
    expect(slug).toBe('smokey-jollof-rice-3');
  });
});
