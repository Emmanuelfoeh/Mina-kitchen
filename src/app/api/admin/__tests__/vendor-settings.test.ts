/**
 * @jest-environment node
 */

jest.mock('next/headers', () => ({
  headers: async () =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('@/test/request').currentTestHeaders(),
}));

import { AuditAction } from '@/lib/audit';
import { db } from '@/lib/db';
import {
  resetDatabase,
  seedFixtures,
  disconnect,
  type Fixtures,
} from '@/test/db';
import { makeRequest, signTestToken, readJson } from '@/test/request';

import {
  GET as readSettings,
  PATCH as saveSettings,
} from '@/app/api/admin/vendor/route';

jest.setTimeout(30_000);

let f: Fixtures;
let ownerToken: string;

beforeEach(async () => {
  await resetDatabase();
  f = await seedFixtures();
  ownerToken = await signTestToken(f.admin);
});

afterAll(disconnect);

function save(body: unknown) {
  return saveSettings(
    makeRequest('/api/admin/vendor', {
      method: 'PATCH',
      token: ownerToken,
      body,
    }),
    undefined
  );
}

describe('a vendor editing itself', () => {
  it('changes its own branding without a platform admin', async () => {
    const { status, body } = await readJson<{
      data: { name: string; primaryColor: string };
    }>(await save({ name: 'Jollof Hub', primaryColor: '#123456' }));

    expect(status).toBe(200);
    expect(body.data.name).toBe('Jollof Hub');

    const vendor = await db.vendor.findUnique({ where: { id: f.vendor.id } });
    expect(vendor?.name).toBe('Jollof Hub');
    expect(vendor?.primaryColor).toBe('#123456');
  });

  it('reads back what it wrote', async () => {
    await save({ businessPhone: '+1 416 555 0100' });

    const { body } = await readJson<{ data: { businessPhone: string } }>(
      await readSettings(
        makeRequest('/api/admin/vendor', { token: ownerToken }),
        undefined
      )
    );

    expect(body.data.businessPhone).toBe('+1 416 555 0100');
  });

  it('records the change, and only the fields that moved', async () => {
    await save({ name: 'Jollof Hub' });

    const entry = await db.auditLog.findFirst({
      where: { action: AuditAction.VendorSettingsUpdated },
    });

    expect(entry?.actorEmail).toBe('admin@example.com');
    expect(entry?.before).toMatchObject({ name: 'Test Kitchen' });
    expect(entry?.after).toMatchObject({ name: 'Jollof Hub' });
  });
});

describe('what the allowlist keeps out', () => {
  it('cannot change its own plan, status or subdomain', async () => {
    const before = await db.vendor.findUnique({ where: { id: f.vendor.id } });

    const { status } = await readJson(
      await save({
        name: 'Still fine',
        // The commercial relationship and the store's identity. A vendor that
        // could set its own status could un-suspend itself.
        plan: 'ENTERPRISE',
        status: 'ACTIVE',
        subdomain: 'stolen',
        customDomain: 'someone-elses-domain.com',
        trialEndsAt: new Date(Date.now() + 10 ** 10),
      })
    );

    expect(status).toBe(200); // the permitted part of the payload still applies

    const after = await db.vendor.findUnique({ where: { id: f.vendor.id } });
    expect(after?.name).toBe('Still fine');
    expect(after?.plan).toBe(before!.plan);
    expect(after?.status).toBe(before!.status);
    expect(after?.subdomain).toBe(before!.subdomain);
    expect(after?.customDomain).toBe(before!.customDomain);
  });

  it('rejects a colour that is not a hex value', async () => {
    // These are written straight into CSS custom properties.
    const { status } = await readJson(
      await save({ primaryColor: 'red; background: url(evil)' })
    );
    expect(status).toBe(400);
  });

  it('rejects malformed opening hours', async () => {
    const { status } = await readJson(
      await save({ openingHours: ['whenever we feel like it'] })
    );
    expect(status).toBe(400);

    const ok = await readJson(
      await save({ openingHours: ['Mo-Fr 11:00-22:00', 'Sa 12:00-23:00'] })
    );
    expect(ok.status).toBe(200);
  });
});

describe('the settings blob', () => {
  it('merges rather than replacing, so unrelated keys survive', async () => {
    // Plan limits and feature flags also live in `settings`, and this endpoint
    // has no business knowing about them — but must not drop them.
    await db.vendor.update({
      where: { id: f.vendor.id },
      data: {
        settings: JSON.stringify({ maxMenuItems: 50, enableAnalytics: true }),
      },
    });

    await save({ openingHours: ['Mo-Fr 11:00-22:00'] });

    const vendor = await db.vendor.findUnique({ where: { id: f.vendor.id } });
    const settings = JSON.parse(vendor!.settings);

    expect(settings.maxMenuItems).toBe(50);
    expect(settings.enableAnalytics).toBe(true);
    expect(settings.openingHours).toEqual(['Mo-Fr 11:00-22:00']);
  });

  it('leaves the other vendor untouched', async () => {
    const before = await db.vendor.findUnique({
      where: { id: f.otherVendor.id },
    });

    await save({ name: 'Jollof Hub', primaryColor: '#abcdef' });

    const after = await db.vendor.findUnique({
      where: { id: f.otherVendor.id },
    });
    expect(after?.name).toBe(before!.name);
    expect(after?.primaryColor).toBe(before!.primaryColor);
  });
});
