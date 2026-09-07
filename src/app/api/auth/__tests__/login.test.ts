/**
 * @jest-environment node
 */

jest.mock('next/headers', () => ({
  headers: async () =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('@/test/request').currentTestHeaders(),
}));

import { resetMemoryRateLimits } from '@/lib/rate-limit';
import {
  resetDatabase,
  seedFixtures,
  disconnect,
  type Fixtures,
} from '@/test/db';
import { makeRequest, readJson } from '@/test/request';

import { POST as login } from '../login/route';

jest.setTimeout(60_000);

const PASSWORD = 'TestPass123';

let f: Fixtures;

beforeEach(async () => {
  await resetDatabase();
  f = await seedFixtures();
  resetMemoryRateLimits();
});

afterAll(disconnect);

async function attempt(
  email: string,
  password: string,
  clientIp = '198.51.100.1'
) {
  return readJson(
    await login(
      makeRequest('/api/auth/login', {
        method: 'POST',
        body: { email, password },
        clientIp,
      })
    )
  );
}

describe('POST /api/auth/login', () => {
  it('signs in with correct credentials', async () => {
    const { status, body } = await attempt(f.customer.email, PASSWORD);
    expect(status).toBe(200);
    expect(body.success).toBe(true);
  });

  it('rejects a wrong password', async () => {
    const { status } = await attempt(f.customer.email, 'WrongPass123');
    expect(status).toBe(401);
  });

  it('gives the same answer for an unknown email as a wrong password', async () => {
    // Different responses here tell an attacker which emails are registered.
    const unknown = await attempt('nobody@example.com', 'WrongPass123');
    const wrong = await attempt(f.customer.email, 'WrongPass123');

    expect(unknown.status).toBe(wrong.status);
    expect(unknown.body.error).toBe(wrong.body.error);
  });
});

describe('per-account lockout', () => {
  it('locks the account after five failures, from any address', async () => {
    // Each attempt comes from a different IP, so only the per-account counter
    // can stop this — the IP limiter never sees the same client twice.
    for (let i = 0; i < 5; i++) {
      const { status } = await attempt(
        f.customer.email,
        'WrongPass123',
        `203.0.113.${i + 1}`
      );
      expect(status).toBe(401);
    }

    const locked = await attempt(
      f.customer.email,
      'WrongPass123',
      '203.0.113.99'
    );
    expect(locked.status).toBe(429);
    expect(String(locked.body.error)).toMatch(/locked/i);
  });

  it('refuses the correct password while locked', async () => {
    for (let i = 0; i < 5; i++) {
      await attempt(f.customer.email, 'WrongPass123', `203.0.113.${i + 1}`);
    }

    const { status } = await attempt(
      f.customer.email,
      PASSWORD,
      '203.0.113.98'
    );
    expect(status).toBe(429);
  });

  it('does not lock a different account', async () => {
    for (let i = 0; i < 5; i++) {
      await attempt(f.customer.email, 'WrongPass123', `203.0.113.${i + 1}`);
    }

    const other = await attempt(
      f.otherCustomer.email,
      PASSWORD,
      '203.0.113.97'
    );
    expect(other.status).toBe(200);
  });

  it('clears the counter on a successful sign-in', async () => {
    for (let i = 0; i < 4; i++) {
      await attempt(f.customer.email, 'WrongPass123', `203.0.113.${i + 1}`);
    }

    // Succeeding resets the budget…
    expect(
      (await attempt(f.customer.email, PASSWORD, '203.0.113.50')).status
    ).toBe(200);

    // …so four more failures still do not lock the account.
    for (let i = 0; i < 4; i++) {
      const { status } = await attempt(
        f.customer.email,
        'WrongPass123',
        `203.0.113.${i + 60}`
      );
      expect(status).toBe(401);
    }
  });
});

describe('per-IP rate limiting', () => {
  it('throttles a single address hammering the endpoint', async () => {
    // The route allows 10 requests per 15 minutes from one IP. Use distinct
    // unknown emails so the per-account counter never trips first.
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) {
      const { status } = await attempt(
        `nobody${i}@example.com`,
        'WrongPass123',
        '198.51.100.42'
      );
      statuses.push(status);
    }

    expect(statuses.slice(0, 10).every(s => s === 401)).toBe(true);
    expect(statuses.slice(10)).toEqual([429, 429]);
  });

  it('leaves other addresses unaffected', async () => {
    for (let i = 0; i < 12; i++) {
      await attempt(`nobody${i}@example.com`, 'WrongPass123', '198.51.100.43');
    }

    const { status } = await attempt(
      f.customer.email,
      PASSWORD,
      '198.51.100.44'
    );
    expect(status).toBe(200);
  });
});
