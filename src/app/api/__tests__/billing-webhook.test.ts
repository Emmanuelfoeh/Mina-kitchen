/**
 * @jest-environment node
 */

jest.mock('next/headers', () => ({
  headers: async () =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('@/test/request').currentTestHeaders(),
}));

import { AuditAction } from '@/lib/audit';
import {
  FakeBillingProvider,
  setBillingProvider,
  type BillingProvider,
} from '@/lib/billing';
import { GRACE_DAYS } from '@/lib/billing/service';
import { runBillingSweep } from '@/lib/billing/sweep';
import { db } from '@/lib/db';
import { canServe } from '@/lib/vendor-access';
import {
  resetDatabase,
  seedFixtures,
  disconnect,
  type Fixtures,
} from '@/test/db';
import { makeRequest, readJson } from '@/test/request';

import { POST as webhook } from '@/app/api/billing/webhook/route';

jest.setTimeout(30_000);

let f: Fixtures;
let provider: FakeBillingProvider;

beforeEach(async () => {
  await resetDatabase();
  f = await seedFixtures();
  provider = new FakeBillingProvider();
  setBillingProvider(provider);
});

afterEach(() => setBillingProvider(null));
afterAll(disconnect);

/** Deliver a signed webhook, the way the provider would. */
async function deliver(event: Record<string, unknown>, signature?: string) {
  const rawBody = JSON.stringify(event);
  const request = makeRequest('/api/billing/webhook', {
    method: 'POST',
    body: event,
    headers: { 'x-paystack-signature': signature ?? provider.sign(rawBody) },
  });
  return readJson<{ status?: string; error?: string }>(await webhook(request));
}

function paymentSucceeded(overrides: Record<string, unknown> = {}) {
  return {
    kind: 'payment_succeeded',
    rawType: 'charge.success',
    vendorId: f.vendor.id,
    reference: `ref_${Math.random().toString(36).slice(2)}`,
    subscriptionId: 'SUB_test',
    emailToken: 'tok_test',
    customerId: 'CUS_test',
    amount: 500_000,
    currency: 'NGN',
    nextPaymentDate: new Date(Date.now() + 30 * 86_400_000).toISOString(),
    ...overrides,
  };
}

function paymentFailed(overrides: Record<string, unknown> = {}) {
  return {
    kind: 'payment_failed',
    rawType: 'invoice.payment_failed',
    vendorId: f.vendor.id,
    invoiceId: `inv_${Math.random().toString(36).slice(2)}`,
    amount: 500_000,
    currency: 'NGN',
    ...overrides,
  };
}

async function setVendor(data: Record<string, unknown>) {
  await db.vendor.update({ where: { id: f.vendor.id }, data });
}

const vendorNow = () => db.vendor.findUnique({ where: { id: f.vendor.id } });

describe('the signature is the credential', () => {
  it('rejects an unsigned delivery', async () => {
    const { status } = await deliver(paymentSucceeded(), '');
    expect(status).toBe(401);
    expect(await db.billingEvent.count()).toBe(0);
  });

  it('rejects a body that was tampered with after signing', async () => {
    const honest = JSON.stringify(paymentSucceeded({ amount: 100 }));
    const signature = provider.sign(honest);

    // Same signature, different body — the amount was raised in flight.
    const { status } = await deliver(
      paymentSucceeded({ amount: 9_999_999 }),
      signature
    );

    expect(status).toBe(401);
    expect(await db.billingEvent.count()).toBe(0);
  });

  it('accepts a correctly signed delivery', async () => {
    const { status, body } = await deliver(paymentSucceeded());
    expect(status).toBe(200);
    expect(body.status).toBe('accepted');
  });
});

describe('providers retry, so delivery is idempotent', () => {
  it('processes a repeated delivery once', async () => {
    const event = paymentSucceeded();

    const first = await deliver(event);
    const second = await deliver(event);

    expect(first.body.status).toBe('accepted');
    // Still 200 — a duplicate is not a failure, and answering non-2xx would
    // make the provider retry it again.
    expect(second.status).toBe(200);
    expect(second.body.status).toBe('duplicate');

    expect(await db.billingEvent.count()).toBe(1);
    expect(await db.invoice.count()).toBe(1);
  });

  it('does not confuse two different events', async () => {
    await deliver(paymentSucceeded());
    await deliver(paymentSucceeded());
    // Different references, so two genuine events rather than a redelivery.
    expect(await db.billingEvent.count()).toBe(2);
  });
});

describe('a payment that succeeds', () => {
  it('activates the vendor and records what was charged', async () => {
    await setVendor({ status: 'TRIALING', trialEndsAt: new Date() });

    const { body } = await deliver(paymentSucceeded());
    expect(body.status).toBe('accepted');

    const vendor = await vendorNow();
    expect(vendor?.status).toBe('ACTIVE');
    expect(vendor?.billingSubscriptionId).toBe('SUB_test');
    // Paystack cannot cancel a subscription without this.
    expect(vendor?.billingEmailToken).toBe('tok_test');
    expect(vendor?.billingPeriodEndsAt).not.toBeNull();

    const invoice = await db.invoice.findFirst();
    expect(invoice?.status).toBe('PAID');
    // Minor units, stored as an integer.
    expect(invoice?.amount).toBe(500_000);
    expect(invoice?.currency).toBe('NGN');
  });

  it('clears arrears and a pending cancellation', async () => {
    await setVendor({
      status: 'PAST_DUE',
      gracePeriodEndsAt: new Date(),
      billingCancelAt: new Date(),
    });

    await deliver(paymentSucceeded());

    const vendor = await vendorNow();
    expect(vendor?.status).toBe('ACTIVE');
    expect(vendor?.gracePeriodEndsAt).toBeNull();
    expect(vendor?.billingCancelAt).toBeNull();
  });

  it('will not grant value the provider does not confirm', async () => {
    // The webhook says paid; the API says otherwise. The API wins.
    jest
      .spyOn(provider as BillingProvider, 'verifyTransaction')
      .mockResolvedValue({ status: 'failed', amount: 0, currency: 'NGN' });

    await setVendor({ status: 'PAST_DUE' });
    const { body } = await deliver(paymentSucceeded());

    expect(body.status).toBe('ignored');
    expect((await vendorNow())?.status).toBe('PAST_DUE');
    expect(await db.invoice.count()).toBe(0);
  });
});

describe('a payment that fails', () => {
  it('starts a grace period rather than closing the store', async () => {
    await setVendor({ status: 'ACTIVE' });

    await deliver(paymentFailed());

    const vendor = await vendorNow();
    expect(vendor?.status).toBe('PAST_DUE');
    expect(vendor?.gracePeriodEndsAt).not.toBeNull();

    // The point of the grace period: the restaurant keeps trading.
    expect(canServe(vendor!, 'storefront')).toBe(true);
    expect(canServe(vendor!, 'admin')).toBe(true);

    const days = Math.round(
      (vendor!.gracePeriodEndsAt!.getTime() - Date.now()) / 86_400_000
    );
    expect(days).toBe(GRACE_DAYS);
  });

  it('does not restart the clock on a second failure', async () => {
    await setVendor({ status: 'ACTIVE' });
    await deliver(paymentFailed());
    const first = (await vendorNow())?.gracePeriodEndsAt;

    await deliver(paymentFailed());
    // A retrying provider must not hand out an extra week each time.
    expect((await vendorNow())?.gracePeriodEndsAt).toEqual(first);
  });

  it('records the failed invoice', async () => {
    await deliver(paymentFailed());
    expect((await db.invoice.findFirst())?.status).toBe('FAILED');
  });
});

describe('cancelling', () => {
  it('does not take effect until the paid period ends', async () => {
    const paidThrough = new Date(Date.now() + 10 * 86_400_000);
    await setVendor({ status: 'ACTIVE', billingPeriodEndsAt: paidThrough });

    await deliver({
      kind: 'subscription_cancelled',
      rawType: 'subscription.disable',
      vendorId: f.vendor.id,
    });

    const vendor = await vendorNow();
    // They paid for the month; they keep the month.
    expect(vendor?.status).toBe('ACTIVE');
    expect(vendor?.billingCancelAt).toEqual(paidThrough);
    expect(canServe(vendor!, 'storefront')).toBe(true);
  });
});

describe('events we cannot act on', () => {
  it('accepts an event for a vendor we do not have', async () => {
    const { status, body } = await deliver(
      paymentSucceeded({
        vendorId: 'nope',
        subscriptionId: undefined,
        customerId: undefined,
      })
    );

    // 200: asking the provider to retry forever an event that can never land
    // is a queue that never drains.
    expect(status).toBe(200);
    expect(body.status).toBe('unknown_vendor');

    // Still recorded — this is how you find out a webhook is misconfigured.
    const event = await db.billingEvent.findFirst();
    expect(event?.processedAt).not.toBeNull();
    expect(event?.vendorId).toBeNull();
  });

  it('refuses an impossible transition instead of forcing it', async () => {
    // CANCELLED is terminal. A late payment must not silently revive a store
    // whose data was already cascaded away.
    await setVendor({ status: 'CANCELLED' });

    const { status } = await deliver(paymentSucceeded());
    expect(status).toBe(200);
    expect((await vendorNow())?.status).toBe('CANCELLED');
  });

  it('records an unrecognised event without acting on it', async () => {
    const { body } = await deliver({
      kind: 'ignored',
      rawType: 'transfer.success',
      vendorId: f.vendor.id,
    });

    expect(body.status).toBe('ignored');
    expect(await db.billingEvent.count()).toBe(1);
    expect((await vendorNow())?.status).toBe('ACTIVE');
  });
});

describe('the sweep closes what no webhook will', () => {
  it('suspends a trial that ended unpaid', async () => {
    await setVendor({
      status: 'TRIALING',
      trialEndsAt: new Date(Date.now() - 86_400_000),
      billingSubscriptionId: null,
    });

    const result = await runBillingSweep();

    expect(result.trialExpired).toContain(f.vendor.id);
    const vendor = await vendorNow();
    expect(vendor?.status).toBe('SUSPENDED');
    // Suspended, never cancelled: they must still be able to log in and pay.
    expect(canServe(vendor!, 'admin')).toBe(true);
    expect(canServe(vendor!, 'storefront')).toBe(false);

    expect(
      await db.auditLog.count({
        where: { action: AuditAction.BillingTrialExpired },
      })
    ).toBe(1);
  });

  it('leaves a trial alone once they have subscribed', async () => {
    await setVendor({
      status: 'TRIALING',
      trialEndsAt: new Date(Date.now() - 86_400_000),
      billingSubscriptionId: 'SUB_paid',
    });

    const result = await runBillingSweep();
    expect(result.trialExpired).not.toContain(f.vendor.id);
    expect((await vendorNow())?.status).toBe('TRIALING');
  });

  it('suspends when the grace period runs out', async () => {
    await setVendor({
      status: 'PAST_DUE',
      gracePeriodEndsAt: new Date(Date.now() - 1000),
    });

    const result = await runBillingSweep();

    expect(result.graceExpired).toContain(f.vendor.id);
    expect((await vendorNow())?.status).toBe('SUSPENDED');
  });

  it('waits while the grace period is still running', async () => {
    await setVendor({
      status: 'PAST_DUE',
      gracePeriodEndsAt: new Date(Date.now() + 86_400_000),
    });

    await runBillingSweep();
    expect((await vendorNow())?.status).toBe('PAST_DUE');
  });

  it('closes a cancellation when its date arrives', async () => {
    await setVendor({
      status: 'ACTIVE',
      billingCancelAt: new Date(Date.now() - 1000),
    });

    const result = await runBillingSweep();
    expect(result.cancellationTookEffect).toContain(f.vendor.id);
    expect((await vendorNow())?.status).toBe('SUSPENDED');
  });

  it('is safe to run twice', async () => {
    await setVendor({
      status: 'PAST_DUE',
      gracePeriodEndsAt: new Date(Date.now() - 1000),
    });

    await runBillingSweep();
    const second = await runBillingSweep();

    // Nothing left to do, and no second audit entry.
    expect(second.graceExpired).toHaveLength(0);
    expect(
      await db.auditLog.count({
        where: { action: AuditAction.BillingGraceExpired },
      })
    ).toBe(1);
  });
});
