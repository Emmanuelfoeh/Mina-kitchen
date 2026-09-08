/**
 * @jest-environment node
 */

jest.mock('next/headers', () => ({
  headers: async () =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('@/test/request').currentTestHeaders(),
}));

import type { VendorStatus } from '@prisma/client';

import { db } from '@/lib/db';
import { getAuthUser } from '@/lib/auth';
import { getCurrentVendorId } from '@/lib/vendor-context';
import { vendorAccess } from '@/lib/vendor-access';
import {
  resetDatabase,
  seedFixtures,
  disconnect,
  type Fixtures,
} from '@/test/db';
import { makeRequest, signTestToken, readJson } from '@/test/request';

import { GET as adminMenuItems } from '@/app/api/admin/menu/items/route';

jest.setTimeout(30_000);

let f: Fixtures;

beforeEach(async () => {
  await resetDatabase();
  f = await seedFixtures();
});

afterAll(disconnect);

async function setStatus(status: VendorStatus, trialEndsAt?: Date) {
  await db.vendor.update({
    where: { id: f.vendor.id },
    data: { status, trialEndsAt: trialEndsAt ?? null },
  });
}

/**
 * The defect this phase closes.
 *
 * There used to be two ways to resolve a vendor, and only one checked its
 * status. `getCurrentVendor()` refused a suspended vendor; `getAuthUser()`
 * resolved it by hostname and did not look at status at all. So suspending a
 * vendor stopped the handlers that happened to ask for a vendor id and left
 * every handler that only authenticated still serving.
 */
describe('suspension is enforced wherever the request enters', () => {
  it('turns away a diner of a suspended vendor at the auth layer', async () => {
    await setStatus('SUSPENDED');

    const token = await signTestToken(f.customer);
    const request = makeRequest('/api/orders', { token });

    // This is the assertion that used to fail: getAuthUser resolved the
    // suspended vendor happily and returned the user.
    expect(await getAuthUser(request)).toBeNull();
  });

  it('and at the vendor-context layer, which always did', async () => {
    await setStatus('SUSPENDED');
    makeRequest('/api/menu/items');

    expect(await getCurrentVendorId()).toBeNull();
  });

  it('keeps serving a diner while the vendor is active', async () => {
    const token = await signTestToken(f.customer);
    const request = makeRequest('/api/orders', { token });

    expect(await getAuthUser(request)).not.toBeNull();
  });

  it('closes the storefront but leaves the vendor admin reachable', async () => {
    await setStatus('SUSPENDED');

    // Suspension has to stop the vendor taking orders. It must not lock them
    // out of the back office, which is where they would resolve whatever
    // caused the suspension.
    const token = await signTestToken(f.admin);
    const response = await adminMenuItems(
      makeRequest('/api/admin/menu/items', { token }),
      undefined
    );

    expect(response.status).toBe(200);
  });

  it('closes both surfaces once the account is cancelled', async () => {
    await setStatus('CANCELLED');

    const token = await signTestToken(f.admin);
    const { status, body } = await readJson(
      await adminMenuItems(
        makeRequest('/api/admin/menu/items', { token }),
        undefined
      )
    );

    expect(status).toBe(403);
    expect(body).toMatchObject({ reason: 'cancelled' });
  });

  it('closes the storefront when a trial lapses, keeping admin open', async () => {
    await setStatus('TRIALING', new Date(Date.now() - 86_400_000));

    const customerToken = await signTestToken(f.customer);
    expect(
      await getAuthUser(makeRequest('/api/orders', { token: customerToken }))
    ).toBeNull();

    const adminToken = await signTestToken(f.admin);
    const response = await adminMenuItems(
      makeRequest('/api/admin/menu/items', { token: adminToken }),
      undefined
    );
    expect(response.status).toBe(200);
  });
});

describe('the access table', () => {
  const published = new Date();

  // [status, trialEndsAt, publishedAt, storefront, admin]
  const cases = [
    ['PENDING_VERIFICATION', undefined, published, false, true],
    ['TRIALING', new Date(Date.now() + 86_400_000), published, true, true],
    ['TRIALING', new Date(Date.now() - 86_400_000), published, false, true],
    ['ACTIVE', undefined, published, true, true],
    ['PAST_DUE', undefined, published, true, true],
    ['SUSPENDED', undefined, published, false, true],
    ['CANCELLED', undefined, published, false, false],
    // The half-built-store rule: healthy status, nothing to sell.
    ['ACTIVE', undefined, undefined, false, true],
    ['TRIALING', new Date(Date.now() + 86_400_000), undefined, false, true],
  ] as const;

  it.each(cases)(
    '%s (trial %s, published %s) → storefront %s, admin %s',
    (status, trialEndsAt, publishedAt, storefront, admin) => {
      const access = vendorAccess({ status, trialEndsAt, publishedAt });
      expect(access.storefront).toBe(storefront);
      expect(access.admin).toBe(admin);
    }
  );

  it('flags a vendor in arrears rather than closing it', () => {
    // Still selling, on a grace period — but the diner is told.
    const access = vendorAccess({
      status: 'PAST_DUE',
      trialEndsAt: undefined,
      publishedAt: published,
    });
    expect(access.storefront).toBe(true);
    expect(access.banner).toBe('past_due');
  });
});
