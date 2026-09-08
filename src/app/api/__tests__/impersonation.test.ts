/**
 * @jest-environment node
 */

jest.mock('next/headers', () => ({
  headers: async () =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('@/test/request').currentTestHeaders(),
}));

import { AuditAction } from '@/lib/audit';
import { getAuthUser } from '@/lib/auth';
import { db } from '@/lib/db';
import {
  IMPERSONATION_COOKIE,
  issueImpersonationToken,
} from '@/lib/impersonation';
import {
  resetDatabase,
  seedFixtures,
  disconnect,
  type Fixtures,
} from '@/test/db';
import { makeRequest, signTestToken, readJson } from '@/test/request';

import {
  GET as listItems,
  POST as createItem,
} from '@/app/api/admin/menu/items/route';
import { PATCH as patchSettings } from '@/app/api/admin/vendor/route';
import {
  POST as startImpersonation,
  DELETE as stopImpersonation,
} from '@/app/api/platform/impersonate/route';

jest.setTimeout(30_000);

let f: Fixtures;
let platformAdmin: { id: string; email: string };
let platformToken: string;

beforeEach(async () => {
  await resetDatabase();
  f = await seedFixtures();

  platformAdmin = await db.user.create({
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

  // The vendor needs an owner for there to be a view worth borrowing.
  await db.vendor.update({
    where: { id: f.vendor.id },
    data: { ownerId: f.admin.id },
  });
});

afterAll(disconnect);

/** Start a session and return the cookie the browser would then hold. */
async function start(write: boolean) {
  const response = await startImpersonation(
    makeRequest('/api/platform/impersonate', {
      method: 'POST',
      token: platformToken,
      body: { vendorId: f.vendor.id, write, reason: 'Investigating a refund' },
    }),
    undefined
  );

  const cookie = response.headers.get('set-cookie') ?? '';
  const token = /impersonation-token=([^;]+)/.exec(cookie)?.[1] ?? '';
  return { response, token };
}

/** A request carrying an impersonation cookie, the way a browser would. */
function asImpersonator(
  path: string,
  token: string,
  init: { method?: string; body?: unknown } = {}
) {
  return makeRequest(path, {
    ...init,
    headers: { cookie: `${IMPERSONATION_COOKIE}=${token}` },
  });
}

describe('starting a session', () => {
  it('issues a short-lived cookie and records who and why', async () => {
    const { response, token } = await start(false);

    expect(response.status).toBe(200);
    expect(token).toBeTruthy();

    const entry = await db.auditLog.findFirst({
      where: { action: AuditAction.ImpersonationStarted },
    });

    // The actor is the real person, always.
    expect(entry?.actorEmail).toBe('ops@platform.example');
    expect(entry?.impersonating).toBe(true);
    expect(entry?.impersonatedUserId).toBe(f.admin.id);
    expect(entry?.after).toMatchObject({
      reason: 'Investigating a refund',
      write: false,
    });
  });

  it('requires a reason', async () => {
    const { status } = await readJson(
      await startImpersonation(
        makeRequest('/api/platform/impersonate', {
          method: 'POST',
          token: platformToken,
          body: { vendorId: f.vendor.id },
        }),
        undefined
      )
    );
    expect(status).toBe(400);
  });

  it('is refused to anyone but a platform admin', async () => {
    const { status } = await readJson(
      await startImpersonation(
        makeRequest('/api/platform/impersonate', {
          method: 'POST',
          token: await signTestToken(f.admin),
          body: { vendorId: f.vendor.id, reason: 'nosy' },
        }),
        undefined
      )
    );
    expect(status).toBe(403);
  });
});

describe('what a support session can do', () => {
  it('sees the vendor’s data', async () => {
    const { token } = await start(false);

    const response = await listItems(
      asImpersonator('/api/admin/menu/items', token),
      undefined
    );
    expect(response.status).toBe(200);
  });

  it('is read-only unless write access was asked for', async () => {
    const { token } = await start(false);

    const { status, body } = await readJson<{ reason?: string }>(
      await patchSettings(
        asImpersonator('/api/admin/vendor', token, {
          method: 'PATCH',
          body: { name: 'Renamed by support' },
        }),
        undefined
      )
    );

    expect(status).toBe(403);
    expect(body.reason).toBe('impersonation_read_only');

    // And nothing changed.
    const vendor = await db.vendor.findUnique({ where: { id: f.vendor.id } });
    expect(vendor?.name).toBe('Test Kitchen');
  });

  it('can write when write access was explicitly granted', async () => {
    const { token } = await start(true);

    const { status } = await readJson(
      await patchSettings(
        asImpersonator('/api/admin/vendor', token, {
          method: 'PATCH',
          body: { name: 'Fixed by support' },
        }),
        undefined
      )
    );

    expect(status).toBe(200);
    const vendor = await db.vendor.findUnique({ where: { id: f.vendor.id } });
    expect(vendor?.name).toBe('Fixed by support');
  });

  it('names the real person in the audit trail, not the vendor', async () => {
    const { token } = await start(true);

    await patchSettings(
      asImpersonator('/api/admin/vendor', token, {
        method: 'PATCH',
        body: { name: 'Fixed by support' },
      }),
      undefined
    );

    const entry = await db.auditLog.findFirst({
      where: { action: AuditAction.VendorSettingsUpdated },
    });

    // The whole reason "view as vendor" is safe to offer: the vendor's own
    // admin did not do this, and the log says so.
    expect(entry?.actorEmail).toBe('ops@platform.example');
    expect(entry?.actorId).toBe(platformAdmin.id);
    expect(entry?.impersonating).toBe(true);
    expect(entry?.impersonatedUserId).toBe(f.admin.id);
  });

  it('resolves as the vendor’s user, so ordinary handlers need no special case', async () => {
    const { token } = await start(false);

    const user = await getAuthUser(
      asImpersonator('/api/admin/menu/items', token)
    );

    expect(user?.id).toBe(f.admin.id);
    expect(user?.vendorId).toBe(f.vendor.id);
    expect(user?.impersonation?.actorId).toBe(platformAdmin.id);
  });
});

describe('ending a session', () => {
  it('clears the cookie and records the stop', async () => {
    const { token } = await start(false);

    const response = await stopImpersonation(
      asImpersonator('/api/platform/impersonate', token, { method: 'DELETE' })
    );

    expect(response.status).toBe(200);
    // Max-Age=0 is what removes it.
    expect(response.headers.get('set-cookie')).toMatch(/Max-Age=0/i);

    expect(
      await db.auditLog.count({
        where: { action: AuditAction.ImpersonationStopped },
      })
    ).toBe(1);
  });

  it('can be ended without the platform role', async () => {
    // On the vendor host the caller resolves as the vendor, so requiring the
    // platform role here would make the only way out be waiting for expiry.
    const { token } = await start(false);
    const response = await stopImpersonation(
      asImpersonator('/api/platform/impersonate', token, { method: 'DELETE' })
    );
    expect(response.status).toBe(200);
  });
});

describe('a forged or stale session', () => {
  it('is refused when the token is not ours', async () => {
    const user = await getAuthUser(
      asImpersonator('/api/admin/menu/items', 'not-a-real-token')
    );
    expect(user).toBeNull();
  });

  it('ends when the subject no longer belongs to that vendor', async () => {
    const token = await issueImpersonationToken({
      actorId: platformAdmin.id,
      actorEmail: platformAdmin.email,
      vendorId: f.vendor.id,
      // A user at the *other* vendor. The token says otherwise; the database
      // wins.
      subjectUserId: f.otherCustomer.id,
      subjectEmail: f.otherCustomer.email,
      write: false,
    });

    await db.user.update({
      where: { id: f.otherCustomer.id },
      data: { vendorId: f.otherVendor.id },
    });

    const user = await getAuthUser(
      asImpersonator('/api/admin/menu/items', token)
    );
    expect(user).toBeNull();
  });

  it('cannot create data on a vendor while read-only', async () => {
    const { token } = await start(false);
    const category = await db.menuCategory.findFirst({
      where: { vendorId: f.vendor.id },
    });

    const { status } = await readJson(
      await createItem(
        asImpersonator('/api/admin/menu/items', token, {
          method: 'POST',
          body: {
            name: 'Ghost dish',
            description: 'x',
            basePrice: 1,
            categoryId: category!.id,
            status: 'ACTIVE',
          },
        }),
        undefined
      )
    );

    expect(status).toBe(403);
  });
});
