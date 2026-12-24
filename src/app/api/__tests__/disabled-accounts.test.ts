/**
 * @jest-environment node
 */

jest.mock('next/headers', () => ({
  headers: async () =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('@/test/request').currentTestHeaders(),
}));

import { db } from '@/lib/db';
import { resetMemoryRateLimits } from '@/lib/rate-limit';
import {
  disconnect,
  resetDatabase,
  seedFixtures,
  type Fixtures,
} from '@/test/db';
import { makeRequest, readJson, signTestToken } from '@/test/request';

import { GET as exportUsers } from '@/app/api/admin/users/export/route';
import {
  GET as listUsers,
  PATCH as updateMany,
} from '@/app/api/admin/users/route';
import {
  DELETE as deleteUser,
  GET as getUser,
  PATCH as updateUser,
} from '@/app/api/admin/users/[id]/route';
import { POST as login } from '@/app/api/auth/login/route';
import { GET as me } from '@/app/api/auth/me/route';
import {
  GET as getProfile,
  PATCH as updateProfile,
} from '@/app/api/users/[id]/route';

jest.setTimeout(30_000);

let f: Fixtures;
let owner: string;

beforeEach(async () => {
  await resetDatabase();
  resetMemoryRateLimits();
  f = await seedFixtures();
  owner = await signTestToken(f.admin);
});
afterAll(disconnect);

const signIn = async (email: string, password = 'TestPass123') =>
  readJson<{ error?: string }>(
    await login(
      makeRequest('/api/auth/login', {
        method: 'POST',
        body: { email, password },
      })
    )
  );

const session = async (token: string) =>
  (await me(makeRequest('/api/auth/me', { token }))).status;

const change = async (id: string, body: object, token = owner) =>
  (
    await updateUser(
      makeRequest(`/api/admin/users/${id}`, { method: 'PATCH', body, token }),
      undefined
    )
  ).status;

const changeMany = async (body: object) =>
  (
    await updateMany(
      makeRequest('/api/admin/users', {
        method: 'PATCH',
        body: { ...body, bulkAction: true },
        token: owner,
      }),
      undefined
    )
  ).status;

const account = (id: string) => db.user.findUniqueOrThrow({ where: { id } });

describe('an account that is switched off', () => {
  // The old switch was false for everyone who registered, so enforcing it
  // would have locked out every customer.
  it('is not what a new registration is', async () => {
    expect((await account(f.customer.id)).isVerified).toBe(false);
    expect((await signIn(f.customer.email)).status).toBe(200);
  });

  it.each(['staff', 'customer', 'otherwise an owner'])(
    'ends the session and refuses the next sign-in: %s',
    async who => {
      const person = who === 'staff' ? f.staff : f.customer;
      if (who === 'otherwise an owner') {
        await db.user.update({
          where: { id: person.id },
          data: { role: 'VENDOR_OWNER' },
        });
      }
      const token = await signTestToken(person);
      expect(await session(token)).toBe(200);

      expect(await change(person.id, { disabled: true })).toBe(200);

      expect(await session(token)).toBe(401);
      const { status, body } = await signIn(person.email);
      expect(status).toBe(403);
      expect(body.error).toMatch(/disabled/);
    }
  );

  it('says so only to someone who knows the password', async () => {
    await change(f.customer.id, { disabled: true });

    const { status, body } = await signIn(f.customer.email, 'WrongPass123');
    expect(status).toBe(401);
    expect(body.error).toBe('Invalid email or password');
  });

  it('works again once it is switched back on', async () => {
    await change(f.customer.id, { disabled: true });
    await change(f.customer.id, { disabled: false });

    expect((await signIn(f.customer.email)).status).toBe(200);
  });

  it('keeps the date it happened when the form is saved again', async () => {
    await change(f.customer.id, { disabled: true });
    const { disabledAt } = await account(f.customer.id);
    await change(f.customer.id, { disabled: true, name: 'New Name' });

    expect(await account(f.customer.id)).toMatchObject({
      name: 'New Name',
      disabledAt,
    });
  });

  it('can be several at once, or a deletion', async () => {
    const ids = [f.customer.id, f.staff.id];
    expect(await changeMany({ userIds: ids, disabled: true })).toBe(200);
    expect((await account(ids[0])).disabledAt).not.toBeNull();
    expect((await account(ids[1])).disabledAt).not.toBeNull();

    await changeMany({ userIds: ids, disabled: false });
    const { status } = await deleteUser(
      makeRequest(`/api/admin/users/${ids[0]}`, {
        method: 'DELETE',
        token: owner,
      }),
      undefined
    );
    expect(status).toBe(200);
    expect((await account(ids[0])).disabledAt).not.toBeNull();
    expect((await account(ids[1])).disabledAt).toBeNull();
  });

  it('is never your own, nor is your own role yours to change', async () => {
    expect(await change(f.admin.id, { disabled: true })).toBe(400);
    expect(await change(f.admin.id, { role: 'VENDOR_STAFF' })).toBe(400);
    const userIds = [f.customer.id, f.admin.id];
    expect(await changeMany({ userIds, disabled: true })).toBe(400);
    expect(await changeMany({ userIds, role: 'CUSTOMER' })).toBe(400);

    expect(await account(f.admin.id)).toMatchObject({
      disabledAt: null,
      role: 'VENDOR_OWNER',
    });
    expect((await account(f.customer.id)).disabledAt).toBeNull();
  });

  it('can be made staff from the edit form', async () => {
    expect(await change(f.customer.id, { role: 'VENDOR_STAFF' })).toBe(200);
  });
});

describe('a platform operator', () => {
  let operator: Awaited<ReturnType<typeof account>>;

  // Every account belongs to a restaurant, the operator's to the first one.
  beforeEach(async () => {
    operator = await db.user.create({
      data: {
        email: 'operator@platform.example',
        name: 'Zebedee Operator',
        role: 'PLATFORM_ADMIN',
        passwordHash: 'x',
        vendorId: f.vendor.id,
      },
    });
  });

  const profile = (method: 'GET' | 'PATCH', token: string) => {
    const request = makeRequest(`/api/users/${operator.id}`, {
      method,
      token,
      ...(method === 'PATCH' && { body: { name: 'Renamed' } }),
    });
    return (method === 'GET' ? getProfile : updateProfile)(request, undefined);
  };

  it('is not in the restaurant’s list or download', async () => {
    for (const query of ['', '?role=PLATFORM_ADMIN', '?search=Zebedee']) {
      for (const list of [listUsers, exportUsers]) {
        const response = await list(
          makeRequest('/api/admin/users', {
            token: owner,
            searchParams: Object.fromEntries(new URLSearchParams(query)),
          }),
          undefined
        );
        expect(response.status).toBe(200);
        expect(await response.text()).not.toContain(operator.email);
      }
    }
  });

  it('cannot be opened, changed or disabled by the owner', async () => {
    const byId = (method: 'GET' | 'DELETE') =>
      makeRequest(`/api/admin/users/${operator.id}`, { method, token: owner });

    expect((await getUser(byId('GET'), undefined)).status).toBe(404);
    expect((await deleteUser(byId('DELETE'), undefined)).status).toBe(404);
    expect(await change(operator.id, { role: 'CUSTOMER' })).toBe(404);
    expect(await change(operator.id, { email: 'me@example.com' })).toBe(404);
    expect((await profile('GET', owner)).status).toBe(404);
    expect((await profile('PATCH', owner)).status).toBe(404);
    await changeMany({ userIds: [operator.id], role: 'CUSTOMER' });
    await changeMany({ userIds: [operator.id], disabled: true });

    expect(await account(operator.id)).toEqual(operator);
  });

  it('can still see and edit their own profile', async () => {
    const own = await signTestToken(operator);
    expect((await profile('GET', own)).status).toBe(200);
    expect((await profile('PATCH', own)).status).toBe(200);
  });
});
