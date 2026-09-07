/**
 * @jest-environment node
 */

jest.mock('next/headers', () => ({
  headers: async () =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('@/test/request').currentTestHeaders(),
}));

import { db } from '@/lib/db';
import { getTenantFromHostname, isTenantActive } from '@/lib/tenant';
import { getCurrentTenantId } from '@/lib/tenant-context';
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

/** Count queries against the tenants table while `run` executes. */
async function countTenantQueries(
  run: () => Promise<unknown>
): Promise<number> {
  const findMany = jest.spyOn(db.tenant, 'findMany');
  const findUnique = jest.spyOn(db.tenant, 'findUnique');
  const findFirst = jest.spyOn(db.tenant, 'findFirst');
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

describe('tenant resolution cost', () => {
  it('resolves a host in a single query', async () => {
    // Previously two: findUnique(customDomain), then findUnique(subdomain)
    // after the first missed — and the subdomain path is the common case.
    const count = await countTenantQueries(() =>
      getTenantFromHostname('localhost')
    );
    expect(count).toBe(1);
  });

  it('costs one query per resolution across the several callers', async () => {
    // getAuthUser resolves the tenant, then handlers call getCurrentTenantId,
    // which resolves it again. Four resolutions here.
    //
    // This asserts the halving only. The other half of the fix — React's
    // `cache()` collapsing these four into one — needs a React request scope,
    // which Next sets up for route handlers but a bare Jest call cannot. So
    // the real per-request figure is 1; what is provable here is that each
    // resolution now costs one query instead of two.
    const token = await signTestToken(f.customer);
    const request = makeRequest('/api/orders', { token });

    const count = await countTenantQueries(async () => {
      await getAuthUser(request);
      await getCurrentTenantId();
      await getCurrentTenantId();
      await getTenantFromHostname('localhost');
    });

    expect(count).toBe(4); // was 8 before: two queries per resolution
  });
});

describe('tenant resolution correctness', () => {
  it('resolves the default tenant from localhost', async () => {
    const tenant = await getTenantFromHostname('localhost');
    expect(tenant?.id).toBe(f.tenant.id);
  });

  it('ignores the port', async () => {
    const tenant = await getTenantFromHostname('localhost:3000');
    expect(tenant?.id).toBe(f.tenant.id);
  });

  it('resolves a subdomain', async () => {
    const tenant = await getTenantFromHostname('rival.minakitchen.com');
    expect(tenant?.id).toBe(f.otherTenant.id);
  });

  it('prefers a custom domain over a matching subdomain', async () => {
    // Both rows match this host: one by customDomain, one by subdomain. The
    // single OR query returns them in no defined order, so precedence has to
    // be resolved explicitly.
    await db.tenant.update({
      where: { id: f.otherTenant.id },
      data: { customDomain: 'shop.example.com' },
    });
    await db.tenant.update({
      where: { id: f.tenant.id },
      data: { subdomain: 'shop' },
    });

    const tenant = await getTenantFromHostname('shop.example.com');
    expect(tenant?.id).toBe(f.otherTenant.id);
  });

  it('returns null for an unknown host', async () => {
    expect(await getTenantFromHostname('nope.example.com')).toBeNull();
  });

  it('survives a malformed settings blob instead of failing the request', async () => {
    await db.$executeRawUnsafe(
      `UPDATE tenants SET settings = 'not json' WHERE id = $1`,
      f.tenant.id
    );

    const tenant = await getTenantFromHostname('localhost');
    expect(tenant?.id).toBe(f.tenant.id);
    expect(tenant?.settings).toEqual({});
  });

  it('returns real Date objects, so trial expiry compares correctly', async () => {
    const expired = new Date(Date.now() - 86_400_000);
    await db.tenant.update({
      where: { id: f.tenant.id },
      data: { status: 'TRIAL', trialEndsAt: expired },
    });

    const tenant = await getTenantFromHostname('localhost');
    expect(tenant!.trialEndsAt).toBeInstanceOf(Date);
    // A string here would make the comparison false and keep an expired
    // trial serving traffic.
    expect(isTenantActive(tenant!)).toBe(false);
  });

  it('treats a suspended tenant as inactive immediately', async () => {
    await db.tenant.update({
      where: { id: f.tenant.id },
      data: { status: 'SUSPENDED' },
    });

    const tenant = await getTenantFromHostname('localhost');
    expect(isTenantActive(tenant!)).toBe(false);
  });
});
