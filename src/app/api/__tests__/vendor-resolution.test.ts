/**
 * @jest-environment node
 */

jest.mock('next/headers', () => ({
  headers: async () =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('@/test/request').currentTestHeaders(),
}));

import { db } from '@/lib/db';
import { getVendorFromHostname } from '@/lib/vendor';
import { canServe } from '@/lib/vendor-access';
import { getCurrentVendorId } from '@/lib/vendor-context';
import { getAuthUser } from '@/lib/auth';
import {
  resetDatabase,
  seedFixtures,
  disconnect,
  type Fixtures,
} from '@/test/db';
import { makeRequest, signTestToken } from '@/test/request';

jest.setTimeout(30_000);

let f: Fixtures;

beforeEach(async () => {
  await resetDatabase();
  f = await seedFixtures();
});

afterAll(disconnect);

/** Count queries against the vendors table while `run` executes. */
async function countVendorQueries(
  run: () => Promise<unknown>
): Promise<number> {
  const findMany = jest.spyOn(db.vendor, 'findMany');
  const findUnique = jest.spyOn(db.vendor, 'findUnique');
  const findFirst = jest.spyOn(db.vendor, 'findFirst');
  try {
    await run();
    return (
      findMany.mock.calls.length +
      findUnique.mock.calls.length +
      findFirst.mock.calls.length
    );
  } finally {
    findMany.mockRestore();
    findUnique.mockRestore();
    findFirst.mockRestore();
  }
}

describe('vendor resolution cost', () => {
  it('resolves a host in a single query', async () => {
    // Previously two: findUnique(customDomain), then findUnique(subdomain)
    // after the first missed — and the subdomain path is the common case.
    const count = await countVendorQueries(() =>
      getVendorFromHostname('localhost')
    );
    expect(count).toBe(1);
  });

  it('costs one query per resolution across the several callers', async () => {
    // getAuthUser resolves the vendor, then handlers call getCurrentVendorId,
    // which resolves it again. Four resolutions here.
    //
    // This asserts the halving only. The other half of the fix — React's
    // `cache()` collapsing these four into one — needs a React request scope,
    // which Next sets up for route handlers but a bare Jest call cannot. So
    // the real per-request figure is 1; what is provable here is that each
    // resolution now costs one query instead of two.
    const token = await signTestToken(f.customer);
    const request = makeRequest('/api/orders', { token });

    const count = await countVendorQueries(async () => {
      await getAuthUser(request);
      await getCurrentVendorId();
      await getCurrentVendorId();
      await getVendorFromHostname('localhost');
    });

    expect(count).toBe(4); // was 8 before: two queries per resolution
  });
});

describe('vendor resolution correctness', () => {
  it('resolves the default vendor from localhost', async () => {
    const vendor = await getVendorFromHostname('localhost');
    expect(vendor?.id).toBe(f.vendor.id);
  });

  it('ignores the port', async () => {
    const vendor = await getVendorFromHostname('localhost:3000');
    expect(vendor?.id).toBe(f.vendor.id);
  });

  it('resolves a subdomain', async () => {
    const vendor = await getVendorFromHostname('rival.minakitchen.com');
    expect(vendor?.id).toBe(f.otherVendor.id);
  });

  it('prefers a custom domain over a matching subdomain', async () => {
    // Both rows match this host: one by customDomain, one by subdomain. The
    // single OR query returns them in no defined order, so precedence has to
    // be resolved explicitly.
    await db.vendor.update({
      where: { id: f.otherVendor.id },
      data: { customDomain: 'shop.example.com' },
    });
    await db.vendor.update({
      where: { id: f.vendor.id },
      data: { subdomain: 'shop' },
    });

    const vendor = await getVendorFromHostname('shop.example.com');
    expect(vendor?.id).toBe(f.otherVendor.id);
  });

  it('returns null for an unknown host', async () => {
    expect(await getVendorFromHostname('nope.example.com')).toBeNull();
  });

  it('survives a malformed settings blob instead of failing the request', async () => {
    await db.$executeRawUnsafe(
      `UPDATE vendors SET settings = 'not json' WHERE id = $1`,
      f.vendor.id
    );

    const vendor = await getVendorFromHostname('localhost');
    expect(vendor?.id).toBe(f.vendor.id);
    expect(vendor?.settings).toEqual({});
  });

  it('returns real Date objects, so trial expiry compares correctly', async () => {
    const expired = new Date(Date.now() - 86_400_000);
    await db.vendor.update({
      where: { id: f.vendor.id },
      data: { status: 'TRIALING', trialEndsAt: expired },
    });

    const vendor = await getVendorFromHostname('localhost');
    expect(vendor!.trialEndsAt).toBeInstanceOf(Date);
    // A string here would make the comparison false and keep an expired
    // trial serving traffic.
    expect(canServe(vendor!, 'storefront')).toBe(false);
  });

  it('closes a suspended vendor immediately', async () => {
    await db.vendor.update({
      where: { id: f.vendor.id },
      data: { status: 'SUSPENDED' },
    });

    const vendor = await getVendorFromHostname('localhost');
    expect(canServe(vendor!, 'storefront')).toBe(false);
  });
});
