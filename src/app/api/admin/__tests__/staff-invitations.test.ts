/**
 * @jest-environment node
 */

jest.mock('next/headers', () => ({
  headers: async () =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('@/test/request').currentTestHeaders(),
}));

// The invitation token exists only in the email, so the test has to read it
// from the send call — exactly the coupling the design intends.
const sendStaffInvitation = jest.fn().mockResolvedValue(true);
jest.mock('@/lib/notifications', () => ({
  NotificationService: {
    sendStaffInvitation: (...args: unknown[]) => sendStaffInvitation(...args),
  },
}));

import bcrypt from 'bcryptjs';

import { AuditAction } from '@/lib/audit';
import { db } from '@/lib/db';
import { hashInvitationToken } from '@/lib/invitations';
import {
  resetDatabase,
  seedFixtures,
  disconnect,
  type Fixtures,
} from '@/test/db';
import { makeRequest, signTestToken, readJson } from '@/test/request';

import {
  GET as listInvitations,
  POST as invite,
} from '@/app/api/admin/staff/invitations/route';
import { PATCH as updateUser } from '@/app/api/admin/users/[id]/route';
import { DELETE as revoke } from '@/app/api/admin/staff/invitations/[id]/route';
import {
  GET as previewInvitation,
  POST as accept,
} from '@/app/api/auth/accept-invitation/route';

jest.setTimeout(30_000);

let f: Fixtures;
let ownerToken: string;

beforeEach(async () => {
  await resetDatabase();
  f = await seedFixtures();
  ownerToken = await signTestToken(f.admin);
  sendStaffInvitation.mockClear();
  sendStaffInvitation.mockResolvedValue(true);
});

afterAll(disconnect);

const params = (id: string) => ({ params: Promise.resolve({ id }) });

/** Send an invitation and return the token that went out in the email. */
async function sendInvite(
  email: string,
  role: 'VENDOR_STAFF' | 'VENDOR_OWNER' = 'VENDOR_STAFF'
): Promise<string> {
  const { status } = await readJson(
    await invite(
      makeRequest('/api/admin/staff/invitations', {
        method: 'POST',
        token: ownerToken,
        body: { email, role },
      }),
      undefined
    )
  );
  expect(status).toBe(200);

  const call = sendStaffInvitation.mock.calls.at(-1)?.[0] as {
    acceptUrl: string;
  };
  return new URL(call.acceptUrl).searchParams.get('token')!;
}

describe('sending an invitation', () => {
  it('stores only a hash of the token', async () => {
    const token = await sendInvite('chef@example.com');

    const row = await db.vendorInvitation.findFirst({
      where: { email: 'chef@example.com' },
    });

    expect(row).not.toBeNull();
    // The raw value must not be recoverable from the database.
    expect(row!.tokenHash).not.toBe(token);
    expect(row!.tokenHash).toBe(hashInvitationToken(token));
  });

  it('records who invited whom', async () => {
    await sendInvite('chef@example.com');

    const entry = await db.auditLog.findFirst({
      where: { action: AuditAction.StaffInvited },
    });

    expect(entry?.actorEmail).toBe('admin@example.com');
    expect(entry?.targetLabel).toBe('chef@example.com');
    expect(entry?.vendorId).toBe(f.vendor.id);
  });

  it('replaces an earlier invitation rather than leaving two live tokens', async () => {
    const first = await sendInvite('chef@example.com');
    const second = await sendInvite('chef@example.com', 'VENDOR_OWNER');

    expect(second).not.toBe(first);
    expect(
      await db.vendorInvitation.count({ where: { email: 'chef@example.com' } })
    ).toBe(1);

    // Revoking the visible one must not leave the superseded token working.
    const stale = await previewInvitation(
      makeRequest(`/api/auth/accept-invitation?token=${first}`),
      undefined
    );
    expect(stale.status).toBe(404);
  });

  it('refuses to invite someone who already works here', async () => {
    const { status } = await readJson(
      await invite(
        makeRequest('/api/admin/staff/invitations', {
          method: 'POST',
          token: ownerToken,
          body: { email: f.staff.email, role: 'VENDOR_STAFF' },
        }),
        undefined
      )
    );

    expect(status).toBe(409);
  });

  it('reports a failed send instead of claiming success', async () => {
    sendStaffInvitation.mockResolvedValue(false);

    const { status, body } = await readJson<{ error: string }>(
      await invite(
        makeRequest('/api/admin/staff/invitations', {
          method: 'POST',
          token: ownerToken,
          body: { email: 'nowhere@example.com', role: 'VENDOR_STAFF' },
        }),
        undefined
      )
    );

    // The row exists, but nobody was told — saying "sent" would leave the
    // vendor waiting on an email that never went.
    expect(status).toBe(502);
    expect(body.error).toMatch(/could not be sent/i);
  });
});

describe('accepting an invitation', () => {
  it('creates the account with the invited role and signs them in', async () => {
    const token = await sendInvite('chef@example.com', 'VENDOR_STAFF');

    const response = await accept(
      makeRequest('/api/auth/accept-invitation', {
        method: 'POST',
        body: { token, name: 'New Chef', password: 'ChefPass123' },
      }),
      undefined
    );
    const { status } = await readJson(response);

    expect(status).toBe(200);
    expect(response.headers.get('set-cookie')).toContain('auth-token=');

    const user = await db.user.findFirst({
      where: { email: 'chef@example.com', vendorId: f.vendor.id },
    });
    expect(user?.role).toBe('VENDOR_STAFF');
    expect(user?.disabledAt).toBeNull();
    expect(await bcrypt.compare('ChefPass123', user!.passwordHash)).toBe(true);
  });

  describe('once the account is disabled', () => {
    const acceptWith = async (token: string) =>
      (
        await accept(
          makeRequest('/api/auth/accept-invitation', {
            method: 'POST',
            body: { token, name: 'Diner', password: 'ChefPass123' },
          }),
          undefined
        )
      ).status;
    const customer = () =>
      db.user.findUniqueOrThrow({ where: { id: f.customer.id } });
    const disable = () =>
      updateUser(
        makeRequest(`/api/admin/users/${f.customer.id}`, {
          method: 'PATCH',
          body: { disabled: true },
          token: ownerToken,
        }),
        undefined
      );

    it('refuses an invitation from before, so it cannot be undone', async () => {
      const token = await sendInvite(f.customer.email);
      await disable();

      expect(await acceptWith(token)).toBe(404);
      expect((await customer()).disabledAt).not.toBeNull();
    });

    it('lets them back with one sent afterwards', async () => {
      await disable();
      const token = await sendInvite(f.customer.email);

      expect(await acceptWith(token)).toBe(200);
      expect(await customer()).toMatchObject({
        disabledAt: null,
        role: 'VENDOR_STAFF',
      });
    });
  });

  it('cannot demote a platform operator', async () => {
    const token = await sendInvite(f.customer.email);
    await db.user.update({
      where: { id: f.customer.id },
      data: { role: 'PLATFORM_ADMIN' },
    });

    const { status } = await readJson(
      await accept(
        makeRequest('/api/auth/accept-invitation', {
          method: 'POST',
          body: { token },
        }),
        undefined
      )
    );

    expect(status).toBe(404);
    const { role } = await db.user.findUniqueOrThrow({
      where: { id: f.customer.id },
    });
    expect(role).toBe('PLATFORM_ADMIN');
  });

  it('cannot be used twice', async () => {
    const token = await sendInvite('chef@example.com');

    await accept(
      makeRequest('/api/auth/accept-invitation', {
        method: 'POST',
        body: { token, name: 'New Chef', password: 'ChefPass123' },
      }),
      undefined
    );

    const { status, body } = await readJson<{ reason: string }>(
      await accept(
        makeRequest('/api/auth/accept-invitation', {
          method: 'POST',
          body: { token, name: 'Impostor', password: 'OtherPass123' },
        }),
        undefined
      )
    );

    expect(status).toBe(404);
    expect(body.reason).toBe('accepted');
  });

  it('promotes an existing diner without touching their password', async () => {
    const before = await db.user.findFirst({ where: { id: f.customer.id } });
    const token = await sendInvite(f.customer.email, 'VENDOR_STAFF');

    const { status } = await readJson(
      await accept(
        makeRequest('/api/auth/accept-invitation', {
          method: 'POST',
          // A password is offered, and must be ignored: whoever sent the
          // invitation chose the address, so honouring this would turn
          // "invite a colleague" into an account takeover.
          body: { token, name: 'Hijack', password: 'AttackerPass123' },
        }),
        undefined
      )
    );

    expect(status).toBe(200);

    const after = await db.user.findFirst({ where: { id: f.customer.id } });
    expect(after?.role).toBe('VENDOR_STAFF');
    expect(after?.passwordHash).toBe(before!.passwordHash);
    expect(after?.name).toBe(before!.name);
  });

  it('refuses an expired invitation', async () => {
    const token = await sendInvite('chef@example.com');
    await db.vendorInvitation.updateMany({
      where: { email: 'chef@example.com' },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

    const { status, body } = await readJson<{ reason: string }>(
      await accept(
        makeRequest('/api/auth/accept-invitation', {
          method: 'POST',
          body: { token, name: 'Late', password: 'LatePass123' },
        }),
        undefined
      )
    );

    expect(status).toBe(404);
    expect(body.reason).toBe('expired');
  });

  it('refuses a token from another vendor', async () => {
    const token = await sendInvite('chef@example.com');

    // Point the invitation at the rival store; the request still arrives on
    // this host, and the scoped client will not find it.
    await db.vendorInvitation.updateMany({
      where: { email: 'chef@example.com' },
      data: { vendorId: f.otherVendor.id },
    });

    const { status } = await readJson(
      await accept(
        makeRequest('/api/auth/accept-invitation', {
          method: 'POST',
          body: { token, name: 'Stranger', password: 'StrangerPass1' },
        }),
        undefined
      )
    );

    expect(status).toBe(404);
  });
});

describe('revoking an invitation', () => {
  it('stops the link working and records who cancelled it', async () => {
    const token = await sendInvite('chef@example.com');
    const row = await db.vendorInvitation.findFirst({
      where: { email: 'chef@example.com' },
    });

    const { status } = await readJson(
      await revoke(
        makeRequest(`/api/admin/staff/invitations/${row!.id}`, {
          method: 'DELETE',
          token: ownerToken,
        }),
        params(row!.id)
      )
    );
    expect(status).toBe(200);

    const attempt = await readJson<{ reason: string }>(
      await accept(
        makeRequest('/api/auth/accept-invitation', {
          method: 'POST',
          body: { token, name: 'Too late', password: 'TooLatePass1' },
        }),
        undefined
      )
    );
    expect(attempt.status).toBe(404);
    expect(attempt.body.reason).toBe('revoked');

    // Kept, not deleted: "who invited a stranger, and who cancelled it" is
    // the question the log exists to answer.
    const stillThere = await db.vendorInvitation.findFirst({
      where: { email: 'chef@example.com' },
    });
    expect(stillThere?.revokedAt).not.toBeNull();

    const entry = await db.auditLog.findFirst({
      where: { action: AuditAction.StaffInvitationRevoked },
    });
    expect(entry?.actorEmail).toBe('admin@example.com');
  });

  it('drops a revoked invitation off the pending list', async () => {
    await sendInvite('chef@example.com');
    const row = await db.vendorInvitation.findFirst({
      where: { email: 'chef@example.com' },
    });

    await revoke(
      makeRequest(`/api/admin/staff/invitations/${row!.id}`, {
        method: 'DELETE',
        token: ownerToken,
      }),
      params(row!.id)
    );

    const { body } = await readJson<{
      data: { invitations: unknown[] };
    }>(
      await listInvitations(
        makeRequest('/api/admin/staff/invitations', { token: ownerToken }),
        undefined
      )
    );

    expect(body.data.invitations).toHaveLength(0);
  });
});
