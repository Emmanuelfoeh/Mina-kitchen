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

import { POST as createVendor } from '../vendors/route';
import { PATCH as updateVendor } from '../vendors/[id]/route';

jest.setTimeout(30_000);

let f: Fixtures;
let superToken: string;

beforeEach(async () => {
  delete process.env.ENABLE_CUSTOM_DOMAINS;
  await resetDatabase();
  f = await seedFixtures();

  const superAdmin = await db.user.create({
    data: {
      email: 'super@example.com',
      name: 'Super',
      passwordHash: 'x',
      role: 'PLATFORM_ADMIN',
      vendorId: f.vendor.id,
    },
  });
  superToken = await signTestToken(superAdmin);
});

afterAll(disconnect);

const valid = {
  name: 'Jollof Hub',
  subdomain: 'jollofhub',
  businessEmail: 'hello@jollofhub.example',
  businessPhone: '+1-416-555-0000',
};

async function create(body: unknown, token: string | null = superToken) {
  return readJson(
    await createVendor(
      makeRequest('/api/admin/vendors', {
        method: 'POST',
        body,
        token: token ?? undefined,
      })
    )
  );
}

describe('POST /api/admin/vendors — access', () => {
  it('requires a super admin', async () => {
    const adminToken = await signTestToken(f.admin);
    expect((await create(valid, adminToken)).status).toBe(403);
  });

  it('creates a vendor for a super admin', async () => {
    const { status } = await create(valid);
    expect(status).toBe(200);
    expect(
      await db.vendor.findUnique({ where: { subdomain: 'jollofhub' } })
    ).not.toBeNull();
  });
});

describe('reserved subdomains', () => {
  it.each(['www', 'api', 'admin', 'app', 'mail', 'default', 'staging'])(
    'refuses to let a vendor claim %p',
    async subdomain => {
      // Claiming these either shadows platform routing or breaks mail and TLS
      // for the apex domain.
      const before = await db.vendor.count();
      const { status } = await create({ ...valid, subdomain });
      expect(status).toBe(400);
      // Count rather than absence: the fixture vendor already occupies
      // "default", so asserting no such row would fail for the wrong reason.
      expect(await db.vendor.count()).toBe(before);
    }
  );

  it.each(['-leading', 'trailing-', 'ab'])(
    'rejects the malformed subdomain %p',
    async subdomain => {
      expect((await create({ ...valid, subdomain })).status).toBe(400);
    }
  );

  it('accepts an ordinary subdomain', async () => {
    expect((await create({ ...valid, subdomain: 'suya-spot' })).status).toBe(
      200
    );
  });
});

describe('colour validation', () => {
  it.each([
    ['a CSS injection attempt', 'red; background-image: url(//evil)'],
    ['a bare colour name', 'red'],
    ['a short hex', '#fff'],
    ['a non-hex string', 'not-a-colour'],
    ['an rgb() value', 'rgb(255,0,0)'],
  ])('rejects %s', async (_label, primaryColor) => {
    // These values are written straight into a CSS custom property.
    const { status } = await create({ ...valid, primaryColor });
    expect(status).toBe(400);
  });

  it.each(['#FF6B35', '#004e89', '#ABCDEF'])('accepts %s', async color => {
    const { status } = await create({
      ...valid,
      subdomain: `t${color.slice(1).toLowerCase()}`,
      primaryColor: color,
    });
    expect(status).toBe(200);
  });

  it('defaults the colours when none are supplied', async () => {
    await create(valid);
    const vendor = await db.vendor.findUniqueOrThrow({
      where: { subdomain: 'jollofhub' },
    });
    expect(vendor.primaryColor).toMatch(/^#[0-9a-fA-F]{6}$/);
  });
});

describe('custom domain validation', () => {
  it.each([
    ['not a hostname', 'just some text'],
    ['a full URL', 'https://shop.example.com'],
    ['a bare label', 'localhost'],
  ])('rejects %s', async (_label, customDomain) => {
    expect((await create({ ...valid, customDomain })).status).toBe(400);
  });

  const domain = { customDomain: 'shop.example.com' };

  it('accepts a real hostname', async () => {
    process.env.ENABLE_CUSTOM_DOMAINS = 'true';
    expect((await create({ ...valid, ...domain })).status).toBe(200);
  });

  it('is refused while custom domains are switched off', async () => {
    expect((await create({ ...valid, ...domain })).status).toBe(400);

    const patch = async (body: unknown) =>
      (
        await updateVendor(
          makeRequest('/api/admin/vendors/x', {
            method: 'PATCH',
            body,
            token: superToken,
          }),
          { params: Promise.resolve({ id: f.vendor.id }) }
        )
      ).status;

    expect(await patch(domain)).toBe(400);

    // The console sends the whole form back, including a domain already set.
    await db.vendor.update({ where: { id: f.vendor.id }, data: domain });
    expect(await patch({ ...domain, name: 'New name' })).toBe(200);
  });
});
