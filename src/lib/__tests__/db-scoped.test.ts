/**
 * @jest-environment node
 */

import { db } from '@/lib/db';
import { forVendor, VendorScopeError } from '@/lib/db-scoped';
import {
  resetDatabase,
  seedFixtures,
  disconnect,
  type Fixtures,
} from '@/test/db';

jest.setTimeout(30_000);

let f: Fixtures;
/** A menu item belonging to the *other* vendor, to prove it stays invisible. */
let rivalItemId: string;

beforeEach(async () => {
  await resetDatabase();
  f = await seedFixtures();

  const rivalCategory = await db.menuCategory.create({
    data: { name: 'Rival Mains', description: 'x', vendorId: f.otherVendor.id },
  });
  const rivalItem = await db.menuItem.create({
    data: {
      name: 'Rival Jollof',
      slug: 'rival-jollof',
      description: 'Not ours',
      basePrice: 20,
      image: '/x.png',
      tags: '[]',
      vendorId: f.otherVendor.id,
      categoryId: rivalCategory.id,
    },
  });
  rivalItemId = rivalItem.id;
});

afterAll(disconnect);

describe('reads are scoped without asking', () => {
  it('findMany returns only this vendor’s rows', async () => {
    const tx = forVendor(f.vendor.id);
    const items = await tx.menuItem.findMany();

    expect(items.length).toBeGreaterThan(0);
    expect(items.every(item => item.vendorId === f.vendor.id)).toBe(true);
    expect(items.map(item => item.id)).not.toContain(rivalItemId);
  });

  it('count excludes other vendors', async () => {
    const scoped = await forVendor(f.vendor.id).menuItem.count();
    const all = await db.menuItem.count();

    expect(all).toBe(scoped + 1); // the one rival item
  });

  it('findUnique by id cannot reach another vendor’s row', async () => {
    // The dangerous shape: an id arrives from the URL and is looked up
    // directly. Unscoped this returns the rival's dish.
    const leaked = await db.menuItem.findUnique({ where: { id: rivalItemId } });
    expect(leaked).not.toBeNull();

    const scoped = await forVendor(f.vendor.id).menuItem.findUnique({
      where: { id: rivalItemId },
    });
    expect(scoped).toBeNull();
  });

  it('findFirst on a global model is left alone', async () => {
    // Address has no vendorId; scoping it would have to invent a join, and
    // silently returning nothing would be worse than not scoping.
    const address = await forVendor(f.vendor.id).address.findFirst({
      where: { id: f.address.id },
    });
    expect(address?.id).toBe(f.address.id);
  });
});

describe('writes are scoped without asking', () => {
  it('stamps the vendor onto a create', async () => {
    const category = await forVendor(f.vendor.id).menuCategory.create({
      data: { name: 'Sides', description: 'Sides', vendorId: f.vendor.id },
    });

    expect(category.vendorId).toBe(f.vendor.id);
  });

  it('updateMany cannot touch another vendor’s rows', async () => {
    const result = await forVendor(f.vendor.id).menuItem.updateMany({
      where: { id: rivalItemId },
      data: { name: 'Renamed by a stranger' },
    });

    expect(result.count).toBe(0);

    const untouched = await db.menuItem.findUnique({
      where: { id: rivalItemId },
    });
    expect(untouched?.name).toBe('Rival Jollof');
  });

  it('deleteMany cannot reach across vendors', async () => {
    const result = await forVendor(f.vendor.id).menuItem.deleteMany({
      where: { id: rivalItemId },
    });

    expect(result.count).toBe(0);
    expect(await db.menuItem.count({ where: { id: rivalItemId } })).toBe(1);
  });
});

describe('escaping the scope is refused, not ignored', () => {
  it('rejects a query that names a different vendor', async () => {
    // Overriding silently would be the worse failure: the caller believes
    // they are reading another vendor and gets this one's rows instead.
    await expect(
      forVendor(f.vendor.id).menuItem.findMany({
        where: { vendorId: f.otherVendor.id },
      })
    ).rejects.toThrow(VendorScopeError);
  });

  it('rejects a create that names a different vendor', async () => {
    await expect(
      forVendor(f.vendor.id).menuCategory.create({
        data: {
          name: 'Smuggled',
          description: 'x',
          vendorId: f.otherVendor.id,
        },
      })
    ).rejects.toThrow(VendorScopeError);
  });

  it('rejects a compound-unique lookup aimed at another vendor', async () => {
    await expect(
      forVendor(f.vendor.id).menuItem.findUnique({
        where: {
          vendorId_slug: {
            vendorId: f.otherVendor.id,
            slug: 'rival-jollof',
          },
        },
      })
    ).rejects.toThrow(VendorScopeError);
  });

  it('resolves a compound-unique lookup within the scope', async () => {
    const item = await forVendor(f.vendor.id).menuItem.findUnique({
      where: {
        vendorId_slug: { vendorId: f.vendor.id, slug: 'smokey-jollof-rice' },
      },
    });

    expect(item?.id).toBe(f.jollof.id);
  });
});

describe('the Vendor record itself', () => {
  it('is scoped to the bound vendor by id', async () => {
    const tx = forVendor(f.vendor.id);

    expect((await tx.vendor.findMany()).map(v => v.id)).toEqual([f.vendor.id]);

    // Naming another vendor's id is refused rather than quietly answered with
    // null: an explicit id that gets ignored is a bug worth surfacing.
    await expect(
      tx.vendor.findUnique({ where: { id: f.otherVendor.id } })
    ).rejects.toThrow(VendorScopeError);
  });

  it('cannot be created through a scoped client', async () => {
    await expect(
      forVendor(f.vendor.id).vendor.create({
        data: {
          name: 'Sneaky',
          subdomain: 'sneaky',
          businessEmail: 'a@b.c',
          businessPhone: '0',
        },
      })
    ).rejects.toThrow(VendorScopeError);
  });

  it('lets a vendor update its own record', async () => {
    const updated = await forVendor(f.vendor.id).vendor.update({
      where: { id: f.vendor.id },
      data: { name: 'Renamed Kitchen' },
    });

    expect(updated.name).toBe('Renamed Kitchen');
  });
});

describe('the audit log is append-only', () => {
  it('refuses updates and deletes through the scoped client', async () => {
    const tx = forVendor(f.vendor.id);

    await expect(
      tx.auditLog.updateMany({ where: {}, data: { action: 'rewritten' } })
    ).rejects.toThrow(VendorScopeError);

    await expect(tx.auditLog.deleteMany({ where: {} })).rejects.toThrow(
      VendorScopeError
    );
  });
});
