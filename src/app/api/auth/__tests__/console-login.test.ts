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

import { POST as login } from '../login/route';
import { GET as me } from '../me/route';

jest.setTimeout(60_000);

const PASSWORD = 'TestPass123';
// Two parts, so read as a restaurant's address it would be the default store.
const CONSOLE = 'ouradmin.com';
const OPERATOR = 'operator@platform.example';

let f: Fixtures;
let operatorId: string;
const configured = process.env.PLATFORM_ADMIN_HOST;

beforeEach(async () => {
  process.env.PLATFORM_ADMIN_HOST = CONSOLE;
  await resetDatabase();
  resetMemoryRateLimits();
  f = await seedFixtures();
  const { passwordHash } = await db.user.findUniqueOrThrow({
    where: { id: f.customer.id },
  });
  const operator = await db.user.create({
    data: {
      email: OPERATOR,
      name: 'Operator',
      role: 'PLATFORM_ADMIN',
      passwordHash,
      vendorId: f.vendor.id,
    },
  });
  operatorId = operator.id;
});

afterAll(async () => {
  if (configured === undefined) delete process.env.PLATFORM_ADMIN_HOST;
  else process.env.PLATFORM_ADMIN_HOST = configured;
  await disconnect();
});

const signIn = async (email: string, password = PASSWORD, host = CONSOLE) =>
  readJson<{ error?: string; data?: { user: { id: string } } }>(
    await login(
      makeRequest('/api/auth/login', {
        method: 'POST',
        body: { email, password },
        host,
      })
    )
  );

describe('signing in at the console', () => {
  it('admits an operator, who can then use it', async () => {
    const response = await login(
      makeRequest('/api/auth/login', {
        method: 'POST',
        body: { email: OPERATOR.toUpperCase(), password: PASSWORD },
        host: CONSOLE,
      })
    );
    expect(response.status).toBe(200);

    const token = /auth-token=([^;]+)/.exec(
      response.headers.get('set-cookie') ?? ''
    )![1];
    const session = await me(
      makeRequest('/api/auth/me', { token, host: CONSOLE })
    );
    expect(session.status).toBe(200);
  });

  it.each([
    ['owner', () => f.admin],
    ['member of staff', () => f.staff],
    ['customer', () => f.customer],
  ])('refuses a restaurant’s %s, without saying why', async (_who, person) => {
    const refused = await signIn(person().email);
    const unknown = await signIn('nobody@example.com');

    expect(refused.status).toBe(401);
    expect(refused).toEqual(unknown);
  });

  it('refuses a session a restaurant issued', async () => {
    const token = await signTestToken(f.admin);
    const at = async (host: string) =>
      (await me(makeRequest('/api/auth/me', { token, host }))).status;

    expect(await at('localhost')).toBe(200);
    expect(await at(CONSOLE)).toBe(401);
  });

  it('is not confused by a customer with the operator’s email', async () => {
    await db.user.create({
      data: {
        email: OPERATOR,
        name: 'Same address, another restaurant',
        passwordHash: 'x',
        vendorId: f.otherVendor.id,
        createdAt: new Date('2020-01-01'),
      },
    });

    const { status, body } = await signIn(OPERATOR);
    expect(status).toBe(200);
    expect(body.data?.user.id).toBe(operatorId);
  });

  it('locks after five wrong passwords, even for the right one', async () => {
    for (let i = 0; i < 5; i++) {
      expect((await signIn(OPERATOR, 'WrongPass123')).status).toBe(401);
    }
    expect((await signIn(OPERATOR)).status).toBe(429);
  });

  it('refuses a disabled operator', async () => {
    await db.user.update({
      where: { id: operatorId },
      data: { disabledAt: new Date() },
    });

    const { status, body } = await signIn(OPERATOR);
    expect(status).toBe(403);
    expect(body.error).toBe('This account has been disabled.');
  });

  it('leaves an address that is neither unanswered', async () => {
    const { status } = await signIn(OPERATOR, PASSWORD, 'admin.elsewhere.com');
    expect(status).toBe(404);
  });
});
