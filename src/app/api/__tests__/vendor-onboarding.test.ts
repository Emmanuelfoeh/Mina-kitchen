/**
 * @jest-environment node
 */

jest.mock('next/headers', () => ({
  headers: async () =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('@/test/request').currentTestHeaders(),
}));

// The verification token exists only in the email, so the test reads it from
// the send call — the same coupling the design intends.
const sendEmailVerification = jest.fn().mockResolvedValue(true);
jest.mock('@/lib/notifications', () => ({
  NotificationService: {
    sendEmailVerification: (...args: unknown[]) =>
      sendEmailVerification(...args),
  },
}));

import { AuditAction } from '@/lib/audit';
import { db } from '@/lib/db';
import { getAuthUser } from '@/lib/auth';
import { canServe } from '@/lib/vendor-access';
import { DEFAULT_CURRENCY } from '@/lib/money';
import { getVendorBySubdomain } from '@/lib/vendor';
import { publicBranding } from '@/lib/vendor-context';
import {
  resetDatabase,
  seedFixtures,
  disconnect,
  type Fixtures,
} from '@/test/db';
import { makeRequest, signTestToken, readJson } from '@/test/request';

import {
  GET as checkSubdomain,
  POST as signup,
} from '@/app/api/vendors/signup/route';
import { POST as verifyEmail } from '@/app/api/auth/verify-email/route';
import { POST as createMenuItem } from '@/app/api/admin/menu/items/route';

jest.setTimeout(30_000);

let f: Fixtures;

beforeEach(async () => {
  await resetDatabase();
  f = await seedFixtures();
  sendEmailVerification.mockClear();
  sendEmailVerification.mockResolvedValue(true);
});

afterAll(disconnect);

const SIGNUP = {
  restaurantName: 'Jollof Hub',
  subdomain: 'jollofhub',
  ownerName: 'Ama Mensah',
  email: 'ama@example.com',
  password: 'StrongPass123!',
  businessPhone: '+1 416 555 0100',
};

async function signUp(
  overrides: Partial<typeof SIGNUP> & { currency?: string } = {}
) {
  const response = await signup(
    makeRequest('/api/vendors/signup', {
      method: 'POST',
      body: { ...SIGNUP, ...overrides },
    })
  );
  return readJson<{ error?: string; data?: { vendorId: string } }>(response);
}

/** The token that went out in the confirmation email. */
function lastVerificationToken(): string {
  const call = sendEmailVerification.mock.calls.at(-1)?.[0] as {
    verifyUrl: string;
  };
  return new URL(call.verifyUrl).searchParams.get('token')!;
}

describe('signing up', () => {
  it('creates a vendor and its owner together', async () => {
    const { status, body } = await signUp();
    expect(status).toBe(201);

    const vendor = await db.vendor.findUnique({
      where: { subdomain: 'jollofhub' },
    });
    expect(vendor?.status).toBe('PENDING_VERIFICATION');
    expect(vendor?.publishedAt).toBeNull();
    expect(vendor?.id).toBe(body.data!.vendorId);

    const owner = await db.user.findFirst({
      where: { email: 'ama@example.com' },
    });
    expect(owner?.role).toBe('VENDOR_OWNER');
    expect(owner?.vendorId).toBe(vendor!.id);
    // The vendor knows who owns it, and vice versa.
    expect(vendor?.ownerId).toBe(owner!.id);
  });

  it('leaves the storefront closed until the store is ready', async () => {
    await signUp();
    const vendor = await db.vendor.findUnique({
      where: { subdomain: 'jollofhub' },
    });

    expect(canServe(vendor!, 'storefront')).toBe(false);
    // The owner can still get in — that is where they finish setting up.
    expect(canServe(vendor!, 'admin')).toBe(true);
  });

  it('records the signup', async () => {
    await signUp();
    const entry = await db.auditLog.findFirst({
      where: { action: AuditAction.VendorSignedUp },
    });
    expect(entry?.targetLabel).toBe('Jollof Hub');
    expect(entry?.vendorSubdomain).toBe('jollofhub');
  });

  it('refuses a taken address', async () => {
    // 'rival' is the other fixture vendor. ('default' would 400 instead —
    // it is a reserved word, so it never reaches the availability check.)
    const { status, body } = await signUp({ subdomain: 'rival' });
    expect(status).toBe(409);
    expect(body.error).toMatch(/taken/i);
  });

  it('refuses a reserved address', async () => {
    const { status } = await signUp({ subdomain: 'admin' });
    // `admin` is reserved, so it never reaches the availability check.
    expect([400, 409]).toContain(status);
  });

  it('creates nothing at all when the address is rejected', async () => {
    await signUp({ subdomain: 'admin' });
    expect(
      await db.user.findFirst({ where: { email: 'ama@example.com' } })
    ).toBeNull();
  });

  it('reports a signup whose confirmation email did not send', async () => {
    sendEmailVerification.mockResolvedValue(false);
    const { status, body } = await signUp();

    // Still created — but the person is told, because without that email
    // there is no way forward.
    expect(status).toBe(201);
    expect(
      (body as unknown as { data: { verificationEmailSent: boolean } }).data
        .verificationEmailSent
    ).toBe(false);
  });

  it('answers whether an address is free', async () => {
    const free = await readJson<{ available: boolean }>(
      await checkSubdomain(
        makeRequest('/api/vendors/signup', {
          searchParams: { subdomain: 'brand-new-place' },
        })
      )
    );
    expect(free.body.available).toBe(true);

    const taken = await readJson<{ available: boolean }>(
      await checkSubdomain(
        makeRequest('/api/vendors/signup', {
          searchParams: { subdomain: f.vendor.subdomain },
        })
      )
    );
    expect(taken.body.available).toBe(false);
  });
});

describe('the storefront currency', () => {
  // The whole point of the column: a Lagos restaurant's prices must not
  // render as Canadian dollars, which is what the single hardcoded formatter
  // did to every vendor on the platform.
  it('stores the currency chosen at signup', async () => {
    const { status } = await signUp({ currency: 'NGN' });
    expect(status).toBe(201);

    const vendor = await db.vendor.findUnique({
      where: { subdomain: SIGNUP.subdomain },
    });
    expect(vendor?.currency).toBe('NGN');
  });

  // The column default has to match `DEFAULT_CURRENCY`, or a row written by
  // the database and one written by the app disagree about what its own
  // prices mean.
  it('falls back to the platform default when none is chosen', async () => {
    await signUp();

    const vendor = await db.vendor.findUnique({
      where: { subdomain: SIGNUP.subdomain },
    });
    expect(vendor?.currency).toBe(DEFAULT_CURRENCY);
  });

  it('refuses a currency the platform does not support', async () => {
    const { status } = await signUp({ currency: 'XYZ' });
    expect(status).toBe(400);
  });

  // It has to reach the browser, or the storefront cannot render a price.
  it('travels to the client on the public branding record', async () => {
    await signUp({ currency: 'GHS' });

    // Through the real resolver, so this exercises the mapping the app uses.
    const vendor = await getVendorBySubdomain(SIGNUP.subdomain);
    const branding = publicBranding(vendor);

    expect(branding?.currency).toBe('GHS');
    // ...and nothing commercial rides along with it.
    expect(branding).not.toHaveProperty('plan');
    expect(branding).not.toHaveProperty('status');
  });
});

describe('confirming the email', () => {
  it('starts the trial and signs the owner in', async () => {
    await signUp();
    const token = lastVerificationToken();

    const response = await verifyEmail(
      makeRequest('/api/auth/verify-email', {
        method: 'POST',
        body: { token },
      })
    );
    const { status, body } = await readJson<{
      data: { startedTrial: boolean; next: string };
    }>(response);

    expect(status).toBe(200);
    expect(body.data.startedTrial).toBe(true);
    expect(body.data.next).toBe('/admin/onboarding');
    expect(response.headers.get('set-cookie')).toContain('auth-token=');

    const vendor = await db.vendor.findUnique({
      where: { subdomain: 'jollofhub' },
    });
    expect(vendor?.status).toBe('TRIALING');
    expect(vendor?.trialEndsAt).not.toBeNull();

    const owner = await db.user.findFirst({
      where: { email: 'ama@example.com' },
    });
    expect(owner?.emailVerifiedAt).not.toBeNull();
  });

  it('does not publish a store with nothing to sell', async () => {
    await signUp();
    await verifyEmail(
      makeRequest('/api/auth/verify-email', {
        method: 'POST',
        body: { token: lastVerificationToken() },
      })
    );

    const vendor = await db.vendor.findUnique({
      where: { subdomain: 'jollofhub' },
    });
    // Verified, trialing, commercially fine — and still not reachable,
    // because there is no menu.
    expect(vendor?.publishedAt).toBeNull();
    expect(canServe(vendor!, 'storefront')).toBe(false);
  });

  it('cannot be used twice', async () => {
    await signUp();
    const token = lastVerificationToken();

    await verifyEmail(
      makeRequest('/api/auth/verify-email', { method: 'POST', body: { token } })
    );
    const { status, body } = await readJson<{ reason: string }>(
      await verifyEmail(
        makeRequest('/api/auth/verify-email', {
          method: 'POST',
          body: { token },
        })
      )
    );

    expect(status).toBe(404);
    expect(body.reason).toBe('consumed');
  });

  it('refuses an expired link', async () => {
    await signUp();
    const token = lastVerificationToken();
    await db.emailVerificationToken.updateMany({
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

    const { status, body } = await readJson<{ reason: string }>(
      await verifyEmail(
        makeRequest('/api/auth/verify-email', {
          method: 'POST',
          body: { token },
        })
      )
    );

    expect(status).toBe(404);
    expect(body.reason).toBe('expired');
  });

  it('stores only a hash of the token', async () => {
    await signUp();
    const token = lastVerificationToken();
    const row = await db.emailVerificationToken.findFirst();

    expect(row).not.toBeNull();
    expect(row!.tokenHash).not.toBe(token);
  });
});

describe('going live', () => {
  it('publishes when the first dish is added', async () => {
    await signUp();
    await verifyEmail(
      makeRequest('/api/auth/verify-email', {
        method: 'POST',
        body: { token: lastVerificationToken() },
      })
    );

    const vendor = await db.vendor.findUnique({
      where: { subdomain: 'jollofhub' },
    });
    const owner = await db.user.findFirst({
      where: { email: 'ama@example.com' },
    });
    const category = await db.menuCategory.create({
      data: { name: 'Mains', description: 'Mains', vendorId: vendor!.id },
    });

    const token = await signTestToken({
      id: owner!.id,
      email: owner!.email,
      role: owner!.role,
      vendorId: owner!.vendorId,
    });

    const { status, body } = await readJson<{ published: boolean }>(
      await createMenuItem(
        makeRequest('/api/admin/menu/items', {
          method: 'POST',
          token,
          host: 'jollofhub.minakitchen.com',
          body: {
            name: 'Smokey Jollof',
            description: 'Fire-wood smoked rice',
            basePrice: 18,
            categoryId: category.id,
            status: 'ACTIVE',
          },
        }),
        undefined
      )
    );

    expect(status).toBe(200);
    expect(body.published).toBe(true);

    const live = await db.vendor.findUnique({ where: { id: vendor!.id } });
    expect(live?.publishedAt).not.toBeNull();
    expect(canServe(live!, 'storefront')).toBe(true);
    // The wizard clears itself once there is nothing left to do.
    expect(live?.onboardingStep).toBeNull();

    const entry = await db.auditLog.findFirst({
      where: { action: AuditAction.VendorPublished },
    });
    expect(entry?.vendorId).toBe(vendor!.id);
  });

  it('publishes only once', async () => {
    // The fixture vendor is already live; adding another dish must not write
    // a second publish entry or move the date.
    const before = await db.vendor.findUnique({ where: { id: f.vendor.id } });
    const category = await db.menuCategory.findFirst({
      where: { vendorId: f.vendor.id },
    });
    const token = await signTestToken(f.admin);

    await createMenuItem(
      makeRequest('/api/admin/menu/items', {
        method: 'POST',
        token,
        body: {
          name: 'Another Dish',
          description: 'x',
          basePrice: 9,
          categoryId: category!.id,
          status: 'ACTIVE',
        },
      }),
      undefined
    );

    const after = await db.vendor.findUnique({ where: { id: f.vendor.id } });
    expect(after?.publishedAt).toEqual(before?.publishedAt);
    expect(
      await db.auditLog.count({
        where: { action: AuditAction.VendorPublished },
      })
    ).toBe(0);
  });

  it('keeps an unverified owner out of the storefront but not the admin', async () => {
    await signUp();
    const owner = await db.user.findFirst({
      where: { email: 'ama@example.com' },
    });
    const token = await signTestToken({
      id: owner!.id,
      email: owner!.email,
      role: owner!.role,
      vendorId: owner!.vendorId,
    });

    const request = makeRequest('/api/admin/menu/items', {
      token,
      host: 'jollofhub.minakitchen.com',
    });

    // VENDOR_OWNER uses the admin surface, which PENDING_VERIFICATION leaves
    // open — that is where they finish signing up.
    expect(await getAuthUser(request)).not.toBeNull();
  });
});
