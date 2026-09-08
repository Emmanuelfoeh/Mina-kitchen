/**
 * @jest-environment node
 */

jest.mock('next/headers', () => ({
  headers: async () =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('@/test/request').currentTestHeaders(),
}));

// DNS is the one thing that cannot be exercised for real here, so it is the
// one thing mocked. Everything either side of it is the shipping code.
const checkDomainOwnership = jest.fn();
jest.mock('@/lib/domains', () => ({
  ...jest.requireActual('@/lib/domains'),
  checkDomainOwnership: (...args: unknown[]) => checkDomainOwnership(...args),
}));

import { AuditAction } from '@/lib/audit';
import { db } from '@/lib/db';
import {
  resetDatabase,
  seedFixtures,
  disconnect,
  type Fixtures,
} from '@/test/db';
import { makeRequest, signTestToken, readJson } from '@/test/request';

import {
  POST as claim,
  PATCH as verify,
  DELETE as removeDomain,
} from '@/app/api/admin/vendor/domain/route';
import { POST as activate } from '@/app/api/platform/domains/[id]/route';

jest.setTimeout(30_000);

let f: Fixtures;
let ownerToken: string;
let platformToken: string;

beforeEach(async () => {
  await resetDatabase();
  f = await seedFixtures();
  ownerToken = await signTestToken(f.admin);

  const platformAdmin = await db.user.create({
    data: {
      email: 'ops@platform.example',
      name: 'Ops',
      passwordHash: 'x',
      role: 'PLATFORM_ADMIN',
      vendorId: f.vendor.id,
      emailVerifiedAt: new Date(),
    },
  });
  platformToken = await signTestToken({
    ...platformAdmin,
    role: 'PLATFORM_ADMIN',
    vendorId: f.vendor.id,
  });

  checkDomainOwnership.mockResolvedValue({ verified: true });
});

afterAll(disconnect);

async function claimDomain(domain: string, token = ownerToken) {
  const response = await claim(
    makeRequest('/api/admin/vendor/domain', {
      method: 'POST',
      token,
      body: { domain },
    }),
    undefined
  );
  return readJson<{ error?: string; data?: { status: string } }>(response);
}

const params = (id: string) => ({ params: Promise.resolve({ id }) });

const vendorNow = () => db.vendor.findUnique({ where: { id: f.vendor.id } });

describe('claiming a domain routes nothing', () => {
  it('records the claim but leaves customDomain alone', async () => {
    const { status } = await claimDomain('jollofhub.com');
    expect(status).toBe(200);

    const row = await db.domainVerification.findUnique({
      where: { domain: 'jollofhub.com' },
    });
    expect(row?.status).toBe('PENDING');

    // The hijacking vector this closes: typing a domain used to set it
    // directly, so a vendor could claim one they do not own.
    expect((await vendorNow())?.customDomain).toBeNull();
  });

  it('refuses a domain another vendor already claimed', async () => {
    await claimDomain('jollofhub.com');

    await db.domainVerification.updateMany({
      where: { domain: 'jollofhub.com' },
      data: { vendorId: f.otherVendor.id },
    });

    const { status, body } = await claimDomain('jollofhub.com');
    expect(status).toBe(409);
    // Deliberately does not say who has it.
    expect(body.error).not.toMatch(/rival|other/i);
  });

  it('refuses a malformed domain', async () => {
    const { status } = await claimDomain('not a domain');
    expect(status).toBe(400);
  });

  it('issues a fresh token when re-claimed', async () => {
    await claimDomain('jollofhub.com');
    const first = await db.domainVerification.findUnique({
      where: { domain: 'jollofhub.com' },
    });

    await claimDomain('jollofhub.com');
    const second = await db.domainVerification.findUnique({
      where: { domain: 'jollofhub.com' },
    });

    // Proving ownership once must not leave an old proof that still works.
    expect(second?.txtToken).not.toBe(first?.txtToken);
    expect(second?.status).toBe('PENDING');
  });
});

describe('verifying', () => {
  it('moves to VERIFIED when the record is there — and still routes nothing', async () => {
    await claimDomain('jollofhub.com');

    const { status } = await readJson(
      await verify(
        makeRequest('/api/admin/vendor/domain', {
          method: 'PATCH',
          token: ownerToken,
        }),
        undefined
      )
    );
    expect(status).toBe(200);

    const row = await db.domainVerification.findFirst();
    expect(row?.status).toBe('VERIFIED');
    // Verified is not live. Only the platform switches routing on.
    expect((await vendorNow())?.customDomain).toBeNull();
  });

  it('reports why when the record is missing', async () => {
    checkDomainOwnership.mockResolvedValue({
      verified: false,
      reason: 'No record found yet.',
    });
    await claimDomain('jollofhub.com');

    const { body } = await readJson<{ success: boolean; message: string }>(
      await verify(
        makeRequest('/api/admin/vendor/domain', {
          method: 'PATCH',
          token: ownerToken,
        }),
        undefined
      )
    );

    expect(body.success).toBe(false);
    expect(body.message).toMatch(/No record found/);
    expect((await db.domainVerification.findFirst())?.status).toBe('PENDING');
  });
});

describe('activating', () => {
  async function verifiedRow() {
    await claimDomain('jollofhub.com');
    await verify(
      makeRequest('/api/admin/vendor/domain', {
        method: 'PATCH',
        token: ownerToken,
      }),
      undefined
    );
    return db.domainVerification.findFirstOrThrow();
  }

  it('is the only thing that sets customDomain', async () => {
    const row = await verifiedRow();

    const { status } = await readJson(
      await activate(
        makeRequest(`/api/platform/domains/${row.id}`, {
          method: 'POST',
          token: platformToken,
        }),
        params(row.id)
      )
    );

    expect(status).toBe(200);
    expect((await vendorNow())?.customDomain).toBe('jollofhub.com');
    expect(
      await db.auditLog.count({
        where: { action: AuditAction.DomainActivated },
      })
    ).toBe(1);
  });

  it('re-checks DNS immediately before switching traffic on', async () => {
    const row = await verifiedRow();

    // Verified last week, but the record has since been removed — perhaps the
    // domain changed hands.
    checkDomainOwnership.mockResolvedValue({
      verified: false,
      reason: 'Record gone.',
    });

    const { status, body } = await readJson<{ reason?: string }>(
      await activate(
        makeRequest(`/api/platform/domains/${row.id}`, {
          method: 'POST',
          token: platformToken,
        }),
        params(row.id)
      )
    );

    expect(status).toBe(409);
    expect(body.reason).toBe('reverification_failed');
    expect((await vendorNow())?.customDomain).toBeNull();
    expect((await db.domainVerification.findFirst())?.status).toBe('FAILED');
  });

  it('will not activate something never verified', async () => {
    await claimDomain('jollofhub.com');
    const row = await db.domainVerification.findFirstOrThrow();

    const { status } = await readJson(
      await activate(
        makeRequest(`/api/platform/domains/${row.id}`, {
          method: 'POST',
          token: platformToken,
        }),
        params(row.id)
      )
    );

    expect(status).toBe(409);
    expect((await vendorNow())?.customDomain).toBeNull();
  });

  it('is refused to a vendor', async () => {
    const row = await verifiedRow();

    const { status } = await readJson(
      await activate(
        makeRequest(`/api/platform/domains/${row.id}`, {
          method: 'POST',
          token: ownerToken,
        }),
        params(row.id)
      )
    );

    expect(status).toBe(403);
    expect((await vendorNow())?.customDomain).toBeNull();
  });
});

describe('removing', () => {
  it('stops routing as well as dropping the claim', async () => {
    await claimDomain('jollofhub.com');
    await verify(
      makeRequest('/api/admin/vendor/domain', {
        method: 'PATCH',
        token: ownerToken,
      }),
      undefined
    );
    const row = await db.domainVerification.findFirstOrThrow();
    await activate(
      makeRequest(`/api/platform/domains/${row.id}`, {
        method: 'POST',
        token: platformToken,
      }),
      params(row.id)
    );
    expect((await vendorNow())?.customDomain).toBe('jollofhub.com');

    await removeDomain(
      makeRequest('/api/admin/vendor/domain', {
        method: 'DELETE',
        token: ownerToken,
      }),
      undefined
    );

    // Leaving customDomain set with no verification behind it is the exact
    // state this feature exists to prevent.
    expect((await vendorNow())?.customDomain).toBeNull();
    expect(await db.domainVerification.count()).toBe(0);
  });
});
