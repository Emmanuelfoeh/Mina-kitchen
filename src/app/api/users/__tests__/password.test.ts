/**
 * @jest-environment node
 */

jest.mock('next/headers', () => ({
  headers: async () =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('@/test/request').currentTestHeaders(),
}));

import bcrypt from 'bcryptjs';

import { db } from '@/lib/db';
import { getAuthUser } from '@/lib/auth';
import {
  resetDatabase,
  seedFixtures,
  disconnect,
  type Fixtures,
} from '@/test/db';
import { makeRequest, signTestToken, readJson } from '@/test/request';

import { PATCH as changePassword } from '../[id]/password/route';
import { GET as me } from '../../auth/me/route';

jest.setTimeout(30_000);

const CURRENT = 'TestPass123'; // what seedFixtures hashes
const NEXT = 'BrandNewPass456';

let f: Fixtures;
let token: string;

beforeEach(async () => {
  await resetDatabase();
  f = await seedFixtures();
  token = await signTestToken(f.customer);
});

afterAll(disconnect);

async function change(
  body: unknown,
  {
    userId = f.customer.id,
    authToken = token,
  }: { userId?: string; authToken?: string | null } = {}
) {
  return readJson(
    await changePassword(
      makeRequest(`/api/users/${userId}/password`, {
        method: 'PATCH',
        body,
        token: authToken ?? undefined,
      }),
      undefined
    )
  );
}

const valid = { currentPassword: CURRENT, newPassword: NEXT };

describe('PATCH /api/users/[id]/password', () => {
  it('changes the password when the current one is correct', async () => {
    const { status, body } = await change(valid);

    expect(status).toBe(200);
    expect(body.success).toBe(true);

    const user = await db.user.findUniqueOrThrow({
      where: { id: f.customer.id },
    });
    expect(await bcrypt.compare(NEXT, user.passwordHash)).toBe(true);
    expect(await bcrypt.compare(CURRENT, user.passwordHash)).toBe(false);
  });

  it('requires authentication', async () => {
    const { status } = await change(valid, { authToken: null });
    expect(status).toBe(401);
  });

  it('rejects a wrong current password without changing anything', async () => {
    const before = await db.user.findUniqueOrThrow({
      where: { id: f.customer.id },
    });

    const { status, body } = await change({
      currentPassword: 'NotMyPassword1',
      newPassword: NEXT,
    });

    expect(status).toBe(400);
    expect(String(body.error)).toMatch(/current password/i);

    const after = await db.user.findUniqueOrThrow({
      where: { id: f.customer.id },
    });
    expect(after.passwordHash).toBe(before.passwordHash);
    expect(after.passwordChangedAt).toBeNull();
  });

  it('refuses to change someone else’s password', async () => {
    const { status } = await change(valid, { userId: f.otherCustomer.id });
    expect(status).toBe(403);

    const other = await db.user.findUniqueOrThrow({
      where: { id: f.otherCustomer.id },
    });
    expect(await bcrypt.compare(CURRENT, other.passwordHash)).toBe(true);
  });

  it('refuses even for an admin — that is a reset flow, not this one', async () => {
    const adminToken = await signTestToken(f.admin);
    const { status } = await change(valid, {
      userId: f.customer.id,
      authToken: adminToken,
    });
    expect(status).toBe(403);
  });

  it.each([
    ['too short', 'Ab1'],
    ['no uppercase', 'alllowercase1'],
    ['no digit', 'NoDigitsHere'],
    ['no lowercase', 'ALLUPPERCASE1'],
  ])('rejects a weak new password (%s)', async (_label, newPassword) => {
    const { status } = await change({ currentPassword: CURRENT, newPassword });
    expect(status).toBe(400);

    const user = await db.user.findUniqueOrThrow({
      where: { id: f.customer.id },
    });
    expect(await bcrypt.compare(CURRENT, user.passwordHash)).toBe(true);
  });

  it('rejects reusing the current password', async () => {
    const { status, body } = await change({
      currentPassword: CURRENT,
      newPassword: CURRENT,
    });
    expect(status).toBe(400);
    expect(JSON.stringify(body)).toMatch(/different/i);
  });

  it('stamps passwordChangedAt', async () => {
    const before = Date.now();
    await change(valid);

    const user = await db.user.findUniqueOrThrow({
      where: { id: f.customer.id },
    });
    expect(user.passwordChangedAt).not.toBeNull();
    expect(user.passwordChangedAt!.getTime()).toBeGreaterThanOrEqual(
      before - 1000
    );
  });

  it('returns a fresh auth cookie so the caller stays signed in', async () => {
    const response = await changePassword(
      makeRequest(`/api/users/${f.customer.id}/password`, {
        method: 'PATCH',
        body: valid,
        token,
      }),
      undefined
    );

    expect(response.status).toBe(200);
    const setCookie = response.headers.get('set-cookie');
    expect(setCookie).toMatch(/auth-token=/);
    expect(setCookie).toMatch(/HttpOnly/i);
  });
});

describe('password change revokes existing sessions', () => {
  /** Ask /api/auth/me whether a token is still accepted. */
  async function tokenStillWorks(t: string): Promise<boolean> {
    const { status } = await readJson(
      await me(makeRequest('/api/auth/me', { token: t }))
    );
    return status === 200;
  }

  it('accepts a token before the change and rejects it after', async () => {
    // A session on another device, minted a while ago.
    const otherDevice = await signTestToken(f.customer);
    expect(await tokenStillWorks(otherDevice)).toBe(true);

    // Move the change one second into the future so the comparison is
    // unambiguous at the whole-second resolution of `iat`.
    await db.user.update({
      where: { id: f.customer.id },
      data: { passwordChangedAt: new Date(Date.now() + 1000) },
    });

    expect(await tokenStillWorks(otherDevice)).toBe(false);
  });

  it('leaves other users’ sessions alone', async () => {
    const otherUserToken = await signTestToken(f.otherCustomer);

    await db.user.update({
      where: { id: f.customer.id },
      data: { passwordChangedAt: new Date(Date.now() + 1000) },
    });

    expect(await tokenStillWorks(otherUserToken)).toBe(true);
  });

  it('accepts tokens minted after the change', async () => {
    await db.user.update({
      where: { id: f.customer.id },
      data: { passwordChangedAt: new Date(Date.now() - 5000) },
    });

    const fresh = await signTestToken(f.customer);
    expect(await tokenStillWorks(fresh)).toBe(true);
  });

  it('imposes no restriction when passwordChangedAt is null', async () => {
    // Existing users at migration time have NULL and must stay signed in.
    const user = await db.user.findUniqueOrThrow({
      where: { id: f.customer.id },
    });
    expect(user.passwordChangedAt).toBeNull();
    expect(await tokenStillWorks(token)).toBe(true);
  });

  it('keeps the cookie returned by the change itself valid', async () => {
    // The end-to-end property: succeed at changing your password and you are
    // still signed in on this device.
    const response = await changePassword(
      makeRequest(`/api/users/${f.customer.id}/password`, {
        method: 'PATCH',
        body: valid,
        token,
      }),
      undefined
    );
    expect(response.status).toBe(200);

    const setCookie = response.headers.get('set-cookie') ?? '';
    const newToken = /auth-token=([^;]+)/.exec(setCookie)?.[1];
    expect(newToken).toBeTruthy();

    expect(await tokenStillWorks(newToken!)).toBe(true);
    // …while the token that authorised the request is only still valid because
    // it shares the same second; a token from an earlier second is not.
    const authUser = await getAuthUser(
      makeRequest('/api/auth/me', { token: newToken! })
    );
    expect(authUser?.id).toBe(f.customer.id);
  });
});
