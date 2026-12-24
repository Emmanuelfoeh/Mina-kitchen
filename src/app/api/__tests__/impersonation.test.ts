/**
 * @jest-environment node
 */

jest.mock('next/headers', () => ({
  headers: async () =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('@/test/request').currentTestHeaders(),
}));

import { AuditAction } from '@/lib/audit';
import { SignJWT } from 'jose';

import { getAuthUser, getJwtSecret } from '@/lib/auth';
import { db } from '@/lib/db';
import {
  HANDOFF_SECONDS,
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
import { GET as acceptHandoff } from '@/app/api/impersonate/accept/route';
import { POST as placeOrder } from '@/app/api/orders/route';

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

/** Ask the console for a hand-off link. */
async function requestHandoff(
  write: boolean,
  reason = 'Investigating a refund'
) {
  return startImpersonation(
    makeRequest('/api/platform/impersonate', {
      method: 'POST',
      token: platformToken,
      body: { vendorId: f.vendor.id, write, reason },
    }),
    undefined
  );
}

/** Pull the one-minute ticket out of the returned link. */
function ticketFrom(url: string): string {
  return new URL(url).searchParams.get('token') ?? '';
}

/**
 * The whole flow a browser performs: ask the console, then redeem the ticket
 * on the vendor's host, which is where the cookie is actually set.
 */
async function start(write: boolean) {
  const response = await requestHandoff(write);
  const body = await response.clone().json();
  const ticket = ticketFrom(body.data.url);

  const accepted = await acceptHandoff(
    makeRequest('/api/impersonate/accept', { searchParams: { token: ticket } })
  );

  const cookie = accepted.headers.get('set-cookie') ?? '';
  const token = /impersonation-token=([^;]+)/.exec(cookie)?.[1] ?? '';
  return { response, accepted, token, ticket };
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
    const { response, accepted, token } = await start(false);

    expect(response.status).toBe(200);
    // The console sets nothing — its cookie would never reach the vendor's
    // host. The vendor host does, on redemption.
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(accepted.status).toBe(307);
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

  it.each([
    ['the account viewed is disabled', () => f.admin.id, 'disabledAt'],
    ['the operator is disabled', () => platformAdmin.id, 'disabledAt'],
    ['the operator no longer is one', () => platformAdmin.id, 'role'],
  ])('ends when %s', async (_reason, id, field) => {
    const { token } = await start(false);
    const visit = () =>
      getAuthUser(asImpersonator('/api/admin/menu/items', token));
    expect(await visit()).not.toBeNull();

    await db.user.update({
      where: { id: id() },
      data:
        field === 'role' ? { role: 'CUSTOMER' } : { disabledAt: new Date() },
    });

    expect(await visit()).toBeNull();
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

describe('carrying the session across hosts', () => {
  it('hands back a link to the vendor’s host, not the console’s', async () => {
    const response = await requestHandoff(false);
    const body = await response.json();

    const url = new URL(body.data.url);
    // The session belongs on the store's host. A link back to `admin.` would
    // set a cookie that the vendor's admin never receives.
    expect(url.pathname).toBe('/api/impersonate/accept');
    expect(url.hostname).toContain(f.vendor.subdomain);
    expect(body.data.handoffExpiresInSeconds).toBe(HANDOFF_SECONDS);
  });

  it('refuses a ticket presented as a session cookie', async () => {
    const response = await requestHandoff(false);
    const body = await response.json();
    const ticket = ticketFrom(body.data.url);

    // The ticket lives in a URL — in history, in a referrer, on a shared
    // screen. If it also worked as a cookie, its sixty-second life would be
    // decorative.
    const user = await getAuthUser(
      asImpersonator('/api/admin/menu/items', ticket)
    );
    expect(user).toBeNull();
  });

  it('refuses a session cookie replayed as a link', async () => {
    const { token } = await start(false);

    const accepted = await acceptHandoff(
      makeRequest('/api/impersonate/accept', { searchParams: { token } })
    );
    expect(accepted.status).toBe(401);
  });

  it('refuses a ticket redeemed on the wrong store', async () => {
    const response = await requestHandoff(false);
    const body = await response.json();
    const ticket = ticketFrom(body.data.url);

    // Same ticket, presented on the rival's host. A ticket for one store must
    // never open a session on another.
    const accepted = await acceptHandoff(
      makeRequest('/api/impersonate/accept', {
        host: 'rival.minakitchen.com',
        searchParams: { token: ticket },
      })
    );

    expect(accepted.status).toBe(403);
    expect(accepted.headers.get('set-cookie')).toBeNull();
  });

  it('refuses a ticket that has expired', async () => {
    // Signed with an expiry already in the past, rather than moving the
    // clock: jose reads its own time source, and a token that is genuinely
    // stale is what the endpoint will actually meet.
    const stale = await new SignJWT({
      impersonation: true,
      purpose: 'handoff',
      actorId: platformAdmin.id,
      actorEmail: platformAdmin.email,
      vendorId: f.vendor.id,
      userId: f.admin.id,
      subjectEmail: f.admin.email,
      write: false,
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt(Math.floor(Date.now() / 1000) - 3600)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 10)
      .sign(getJwtSecret());

    const accepted = await acceptHandoff(
      makeRequest('/api/impersonate/accept', { searchParams: { token: stale } })
    );

    expect(accepted.status).toBe(401);
    expect(accepted.headers.get('set-cookie')).toBeNull();
  });

  it('carries the read-only flag across the hand-off', async () => {
    const { token } = await start(false);
    const user = await getAuthUser(
      asImpersonator('/api/admin/menu/items', token)
    );
    expect(user?.impersonation?.write).toBe(false);

    const writable = await start(true);
    const writer = await getAuthUser(
      asImpersonator('/api/admin/menu/items', writable.token)
    );
    expect(writer?.impersonation?.write).toBe(true);
  });
});

it('cannot place an order in a read-only session', async () => {
  const body = {
    items: [{ menuItemId: f.plantain.id, quantity: 1 }],
    deliveryType: 'PICKUP',
  };
  const order = async (write: boolean) => {
    const { token } = await start(write);
    return placeOrder(
      makeRequest('/api/orders', {
        method: 'POST',
        body,
        headers: { cookie: `${IMPERSONATION_COOKIE}=${token}` },
      }),
      undefined
    );
  };

  expect((await order(false)).status).toBe(403);
  expect(await db.order.count()).toBe(0);
  expect((await order(true)).status).toBe(200);
});
