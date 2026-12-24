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

import { GET as listUsers } from '@/app/api/admin/users/route';
import { GET as exportUsers } from '@/app/api/admin/users/export/route';

/**
 * The admin's customer filters, and the export that must agree with them.
 *
 * The search box, role select and status select were rendered on the page and
 * wired to nothing, while `UsersTable` held its filters in state with no
 * setters. The API had implemented all of them.
 *
 * The status vocabulary was also wrong, not merely disconnected: "Inactive"
 * and "Pending" both queried `isVerified: false`, so two of the three options
 * returned identical rows. `isVerified` is the account **enabled** flag;
 * whether someone confirmed their email is `emailVerifiedAt`. These pin the
 * two apart.
 */

let f: Fixtures;
let token: string;
let counter = 0;

async function makeUser(opts: {
  name: string;
  email?: string;
  role?: 'CUSTOMER' | 'VENDOR_STAFF' | 'VENDOR_OWNER';
  enabled?: boolean;
  emailConfirmed?: boolean;
  vendorId?: string;
}) {
  counter += 1;

  return db.user.create({
    data: {
      name: opts.name,
      email: opts.email ?? `user${counter}@example.com`,
      passwordHash: 'x',
      role: opts.role ?? 'CUSTOMER',
      isVerified: opts.enabled ?? true,
      emailVerifiedAt: opts.emailConfirmed === false ? null : new Date(),
      vendorId: opts.vendorId ?? f.vendor.id,
    },
  });
}

async function list(params: Record<string, string> = {}) {
  const { status, body } = await readJson<{
    data: {
      users: Array<{ name: string; email: string; role: string }>;
      pagination: { totalCount: number };
    };
  }>(
    await listUsers(
      makeRequest(
        `/api/admin/users?${new URLSearchParams(params).toString()}`,
        { token }
      ),
      undefined
    )
  );

  expect(status).toBe(200);
  return body.data;
}

async function exportCsv(params: Record<string, string> = {}) {
  const response = await exportUsers(
    makeRequest(
      `/api/admin/users/export?${new URLSearchParams(params).toString()}`,
      { token }
    ),
    undefined
  );
  expect(response.status).toBe(200);
  return { response, text: await response.text() };
}

beforeAll(async () => {
  await resetDatabase();
  f = await seedFixtures();
  token = await signTestToken(f.admin);
});

afterAll(disconnect);

beforeEach(async () => {
  // Leave the fixture accounts alone; add the ones these cases are about.
  await db.user.deleteMany({ where: { name: { startsWith: 'T ' } } });

  await makeUser({ name: 'T Ada Nwosu', email: 'ada@example.com' });
  await makeUser({
    name: 'T Chidi Okafor',
    email: 'chidi@example.com',
    enabled: false,
  });
  await makeUser({
    name: 'T Blessing Eze',
    email: 'blessing@example.com',
    emailConfirmed: false,
  });
  await makeUser({
    name: 'T Floor Staff',
    email: 'floor@example.com',
    role: 'VENDOR_STAFF',
  });
  // Another vendor's customer, who must never appear.
  await makeUser({
    name: 'T Rival Diner',
    email: 'rival@example.com',
    vendorId: f.otherVendor.id,
  });
});

describe('filtering customers', () => {
  it('never returns another vendor’s customers', async () => {
    const { users } = await list();
    expect(users.map(u => u.email)).not.toContain('rival@example.com');
  });

  it('searches by name and by email', async () => {
    expect((await list({ search: 'Ada Nwosu' })).users).toHaveLength(1);
    expect((await list({ search: 'chidi@' })).users).toHaveLength(1);
  });

  it('filters by role', async () => {
    const { users } = await list({ role: 'VENDOR_STAFF' });
    expect(users.every(u => u.role === 'VENDOR_STAFF')).toBe(true);
    expect(users.map(u => u.email)).toContain('floor@example.com');
  });

  // Previously an unrecognised role reached Prisma as an invalid enum member
  // and surfaced as a 500 rather than as "no such filter".
  it('ignores a role that is not a real one', async () => {
    const all = await list();
    const nonsense = await list({ role: 'WIZARD' });
    expect(nonsense.pagination.totalCount).toBe(all.pagination.totalCount);
  });

  it('separates disabled accounts from unconfirmed email', async () => {
    const disabled = await list({ status: 'disabled' });
    const unconfirmed = await list({ status: 'unconfirmed' });

    expect(disabled.users.map(u => u.email)).toContain('chidi@example.com');
    expect(disabled.users.map(u => u.email)).not.toContain(
      'blessing@example.com'
    );

    expect(unconfirmed.users.map(u => u.email)).toContain(
      'blessing@example.com'
    );
    expect(unconfirmed.users.map(u => u.email)).not.toContain(
      'chidi@example.com'
    );

    // The bug, stated directly: these two used to be the same query.
    expect(disabled.pagination.totalCount).not.toBe(
      unconfirmed.pagination.totalCount
    );
  });

  it('filters enabled accounts', async () => {
    const { users } = await list({ status: 'enabled' });
    expect(users.map(u => u.email)).toContain('ada@example.com');
    expect(users.map(u => u.email)).not.toContain('chidi@example.com');
  });

  it('refuses to sort on a column that is not sortable', async () => {
    const all = await list();
    const hacked = await list({ sortBy: 'passwordHash' });
    expect(hacked.pagination.totalCount).toBe(all.pagination.totalCount);
  });

  it('combines a search with a status filter', async () => {
    // Matches a disabled account: returned.
    const hit = await list({ search: 'okafor', status: 'disabled' });
    expect(hit.users.map(u => u.email)).toEqual(['chidi@example.com']);

    // Same person, filtered to enabled: the two predicates are ANDed, not ORed.
    const miss = await list({ search: 'okafor', status: 'enabled' });
    expect(miss.users).toHaveLength(0);
  });
});

describe('exporting customers', () => {
  it('serves a downloadable CSV naming the vendor', async () => {
    const { response } = await exportCsv();

    expect(response.headers.get('content-type')).toContain('text/csv');
    expect(response.headers.get('content-disposition')).toContain(
      f.vendor.subdomain
    );
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('narrows to the same rows as the list', async () => {
    const filters = { role: 'VENDOR_STAFF' };
    const { users } = await list(filters);
    const { text } = await exportCsv(filters);

    const rows = text.trim().split('\r\n').slice(1);
    expect(rows).toHaveLength(users.length);
    expect(text).toContain('floor@example.com');
    expect(text).not.toContain('ada@example.com');
  });

  it('never includes another vendor’s customers', async () => {
    const { text } = await exportCsv();
    expect(text).not.toContain('rival@example.com');
  });

  // The export is the place someone would most plausibly leak one by accident.
  it('carries no password hash or token column', async () => {
    const { text } = await exportCsv();
    const header = text.trim().split('\r\n')[0].toLowerCase();

    expect(header).not.toContain('password');
    expect(header).not.toContain('hash');
    expect(header).not.toContain('token');
    expect(text).not.toContain('passwordHash');
  });

  it('spells out enabled and email-confirmed separately', async () => {
    const { text } = await exportCsv();
    const header = text.trim().split('\r\n')[0];

    expect(header).toContain('Account');
    expect(header).toContain('Email confirmed');
    expect(text).toContain('Disabled');
  });

  it('records the export, because it is a bulk read of personal data', async () => {
    await exportCsv();

    const entry = await db.auditLog.findFirst({
      where: { action: 'user.exported' },
      orderBy: { createdAt: 'desc' },
    });

    expect(entry).not.toBeNull();
    expect(entry?.actorId).toBe(f.admin.id);
  });
});
