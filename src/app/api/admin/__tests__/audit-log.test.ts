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
import { AuditAction, recordAudit } from '@/lib/audit';
import {
  resetDatabase,
  seedFixtures,
  disconnect,
  type Fixtures,
} from '@/test/db';
import { makeRequest, signTestToken, readJson } from '@/test/request';

import {
  PATCH as patchVendor,
  DELETE as deleteVendor,
} from '@/app/api/admin/vendors/[id]/route';
import { POST as createUser } from '@/app/api/admin/users/route';
import { PATCH as patchOrder } from '@/app/api/admin/orders/[id]/route';

jest.setTimeout(30_000);

let f: Fixtures;
let platformAdminToken: string;

beforeEach(async () => {
  await resetDatabase();
  f = await seedFixtures();

  const platformAdmin = await db.user.create({
    data: {
      email: 'platform@example.com',
      name: 'Platform Admin',
      passwordHash: await bcrypt.hash('TestPass123', 4),
      role: 'PLATFORM_ADMIN',
      vendorId: f.vendor.id,
    },
  });
  platformAdminToken = await signTestToken(platformAdmin);
});

afterAll(disconnect);

const routeParams = (id: string) => ({ params: Promise.resolve({ id }) });

async function entries(action?: string) {
  return db.auditLog.findMany({
    where: action ? { action } : {},
    orderBy: { createdAt: 'asc' },
  });
}

describe('vendor lifecycle is recorded', () => {
  it('names a status change, its actor, and what moved', async () => {
    const request = makeRequest(`/api/admin/vendors/${f.vendor.id}`, {
      method: 'PATCH',
      token: platformAdminToken,
      body: { status: 'SUSPENDED' },
      headers: { 'user-agent': 'jest' },
    });

    const { status } = await readJson(
      await patchVendor(request, routeParams(f.vendor.id))
    );
    expect(status).toBe(200);

    const [entry] = await entries(AuditAction.VendorStatusChanged);
    expect(entry).toBeDefined();
    expect(entry.actorEmail).toBe('platform@example.com');
    expect(entry.actorRole).toBe('PLATFORM_ADMIN');
    expect(entry.targetType).toBe('Vendor');
    expect(entry.targetLabel).toBe('Test Kitchen');
    expect(entry.vendorSubdomain).toBe('default');
    expect(entry.userAgent).toBe('jest');
    expect(entry.ip).toBeTruthy();
    expect(entry.before).toMatchObject({ status: 'ACTIVE' });
    expect(entry.after).toMatchObject({ status: 'SUSPENDED' });
  });

  it('records only the fields that changed, not the whole row', async () => {
    const request = makeRequest(`/api/admin/vendors/${f.vendor.id}`, {
      method: 'PATCH',
      token: platformAdminToken,
      body: { primaryColor: '#123456' },
    });

    await patchVendor(request, routeParams(f.vendor.id));

    const [entry] = await entries(AuditAction.VendorUpdated);
    // `updatedAt` moves on every write, so it is expected alongside the change.
    expect(Object.keys(entry.after as object).sort()).toEqual([
      'primaryColor',
      'updatedAt',
    ]);
  });

  it('outlives the vendor it describes, and says how much was cascaded', async () => {
    const ordersBefore = await db.order.count({
      where: { vendorId: f.vendor.id },
    });

    const request = makeRequest(`/api/admin/vendors/${f.otherVendor.id}`, {
      method: 'DELETE',
      token: platformAdminToken,
    });
    const { status } = await readJson(
      await deleteVendor(request, routeParams(f.otherVendor.id))
    );
    expect(status).toBe(200);

    // The vendor row is gone; the entry is not. This is the whole reason the
    // log holds no foreign key to Vendor.
    expect(
      await db.vendor.findUnique({ where: { id: f.otherVendor.id } })
    ).toBeNull();

    const [entry] = await entries(AuditAction.VendorDeleted);
    expect(entry.vendorId).toBe(f.otherVendor.id);
    expect(entry.targetLabel).toBe('Rival Kitchen');
    expect(entry.before).toMatchObject({
      subdomain: 'rival',
      cascaded: { users: 0, orders: 0, menuItems: 0 },
    });

    // Sanity: the untouched vendor kept its data.
    expect(await db.order.count({ where: { vendorId: f.vendor.id } })).toBe(
      ordersBefore
    );
  });
});

describe('vendor-plane actions are recorded', () => {
  it('records a user creation without ever storing the password', async () => {
    const adminToken = await signTestToken(f.admin);
    const request = makeRequest('/api/admin/users', {
      method: 'POST',
      token: adminToken,
      body: {
        name: 'New Staff',
        email: 'new-diner@example.com',
        password: 'SuperSecret123',
        role: 'CUSTOMER',
      },
    });

    const { status } = await readJson(await createUser(request, undefined));
    expect(status).toBe(200);

    const [entry] = await entries(AuditAction.UserCreated);
    expect(entry.targetLabel).toBe('new-diner@example.com');
    expect(entry.vendorId).toBe(f.vendor.id);

    const serialized = JSON.stringify(entry);
    expect(serialized).not.toContain('SuperSecret123');
    expect(serialized).not.toContain('$2b$'); // no bcrypt hash either
  });

  it('records an order status change', async () => {
    const order = await db.order.create({
      data: {
        orderNumber: 'MK-TEST-1',
        subtotal: 18,
        tax: 2,
        deliveryFee: 0,
        total: 20,
        status: 'PENDING',
        deliveryType: 'PICKUP',
        vendorId: f.vendor.id,
        customerId: f.customer.id,
      },
    });

    const adminToken = await signTestToken(f.admin);
    const request = makeRequest(`/api/admin/orders/${order.id}`, {
      method: 'PATCH',
      token: adminToken,
      body: { status: 'CONFIRMED' },
    });

    const { status } = await readJson(await patchOrder(request, undefined));
    expect(status).toBe(200);

    const [entry] = await entries(AuditAction.OrderStatusChanged);
    expect(entry.targetLabel).toBe('MK-TEST-1');
    expect(entry.before).toMatchObject({ status: 'PENDING' });
    expect(entry.after).toMatchObject({ status: 'CONFIRMED' });
  });
});

describe('recordAudit fails quietly', () => {
  it('does not throw when the write fails', async () => {
    const spy = jest
      .spyOn(db.auditLog, 'create')
      .mockRejectedValue(new Error('database is on fire'));
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {});

    try {
      // A completed suspension must not be reported as a 500 because the log
      // could not be written — but the entry still has to reach stderr.
      await expect(
        recordAudit({
          action: AuditAction.VendorUpdated,
          actor: { id: 'x', email: 'x@y.z', role: 'PLATFORM_ADMIN' },
          target: { type: 'Vendor', id: f.vendor.id },
        })
      ).resolves.toBeUndefined();

      expect(logged).toHaveBeenCalled();
      expect(String(logged.mock.calls[0][0])).toContain('audit.write_failed');
    } finally {
      spy.mockRestore();
      logged.mockRestore();
    }
  });

  it('redacts secret-looking keys anywhere in the payload', async () => {
    await recordAudit({
      action: AuditAction.UserUpdated,
      actor: null,
      target: { type: 'User', id: f.customer.id },
      after: {
        email: 'a@b.c',
        passwordHash: '$2b$12$something',
        nested: { apiKey: 'sk-live-123', keep: 'visible' },
      },
    });

    const [entry] = await entries(AuditAction.UserUpdated);
    expect(entry.after).toEqual({
      email: 'a@b.c',
      passwordHash: '[redacted]',
      nested: { apiKey: '[redacted]', keep: 'visible' },
    });
  });
});
