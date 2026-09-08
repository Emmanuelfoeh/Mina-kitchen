/**
 * @jest-environment node
 */

import { createHmac } from 'node:crypto';

import { PaystackProvider } from '@/lib/billing/paystack';

const SECRET = 'test-webhook-secret';

const provider = new PaystackProvider(SECRET);

function sign(body: string, secret = SECRET): string {
  return createHmac('sha512', secret).update(body, 'utf8').digest('hex');
}

describe('webhook signatures', () => {
  const body = JSON.stringify({ event: 'charge.success', data: { id: 1 } });

  it('accepts a body signed with the secret key', () => {
    expect(provider.verifyWebhook(body, sign(body))).toBe(true);
  });

  it('is SHA-512, not the SHA-256 most providers use', () => {
    const sha256 = createHmac('sha256', SECRET).update(body).digest('hex');
    expect(provider.verifyWebhook(body, sha256)).toBe(false);
  });

  it('rejects a signature made with a different key', () => {
    expect(provider.verifyWebhook(body, sign(body, 'sk_test_wrong'))).toBe(
      false
    );
  });

  it('rejects when the body changed after signing', () => {
    const signature = sign(body);
    const tampered = JSON.stringify({
      event: 'charge.success',
      data: { id: 2 },
    });
    expect(provider.verifyWebhook(tampered, signature)).toBe(false);
  });

  it('covers the exact bytes, so re-serialising breaks it', () => {
    // The most common integration bug: parsing the JSON and stringifying it
    // again before hashing. Even a whitespace difference is a different body.
    const reserialised = JSON.stringify(JSON.parse(body), null, 2);
    expect(provider.verifyWebhook(reserialised, sign(body))).toBe(false);
  });

  it('rejects a missing signature without throwing', () => {
    expect(provider.verifyWebhook(body, null)).toBe(false);
    expect(provider.verifyWebhook(body, '')).toBe(false);
  });

  it('rejects a signature of the wrong length without throwing', () => {
    // timingSafeEqual throws on length mismatch; that must read as "rejected",
    // not as a 500.
    expect(provider.verifyWebhook(body, 'abc')).toBe(false);
  });

  it('refuses everything when no key is configured', () => {
    const unconfigured = new PaystackProvider('');
    expect(unconfigured.isConfigured).toBe(false);
    expect(unconfigured.verifyWebhook(body, sign(body))).toBe(false);
  });
});

describe('event mapping', () => {
  const parse = (event: string, data: Record<string, unknown>) =>
    provider.parseEvent(JSON.stringify({ event, data }));

  it('reads a successful charge, in minor units', () => {
    const result = parse('charge.success', {
      reference: 'ref_123',
      amount: 500_000,
      currency: 'NGN',
      paid_at: '2026-09-01T10:00:00.000Z',
      customer: { customer_code: 'CUS_1' },
      metadata: { vendorId: 'vendor_1' },
    });

    expect(result.kind).toBe('payment_succeeded');
    expect(result.amount).toBe(500_000); // kobo, not naira
    expect(result.currency).toBe('NGN');
    expect(result.vendorId).toBe('vendor_1');
    expect(result.customerId).toBe('CUS_1');
    expect(result.paidAt?.toISOString()).toBe('2026-09-01T10:00:00.000Z');
  });

  it('reads an unpaid invoice.update as a failure, not an update', () => {
    // Paystack reports the renewal outcome on the invoice. Treating
    // `paid: false` as a no-op would let a failed renewal pass silently.
    expect(parse('invoice.update', { paid: false, id: 7 }).kind).toBe(
      'payment_failed'
    );
    expect(parse('invoice.update', { paid: true, id: 7 }).kind).toBe(
      'payment_succeeded'
    );
  });

  it('reads an explicit payment failure', () => {
    const result = parse('invoice.payment_failed', { id: 9, amount: 1000 });
    expect(result.kind).toBe('payment_failed');
    expect(result.invoiceId).toBe('9');
  });

  it('reads a new subscription, keeping the token needed to cancel it', () => {
    const result = parse('subscription.create', {
      subscription_code: 'SUB_1',
      email_token: 'tok_1',
      next_payment_date: '2026-10-01T00:00:00.000Z',
      customer: { customer_code: 'CUS_1' },
    });

    expect(result.kind).toBe('subscription_created');
    expect(result.subscriptionId).toBe('SUB_1');
    expect(result.emailToken).toBe('tok_1');
    expect(result.nextPaymentDate).toBeInstanceOf(Date);
  });

  it('treats both cancellation shapes the same', () => {
    for (const event of ['subscription.disable', 'subscription.not_renew']) {
      expect(parse(event, { subscription_code: 'SUB_1' }).kind).toBe(
        'subscription_cancelled'
      );
    }
  });

  it('ignores events it has no opinion about', () => {
    // Reacting to an unrecognised event is how a subscription gets cancelled
    // by a transfer notification.
    expect(parse('transfer.success', {}).kind).toBe('ignored');
    expect(parse('customer.identification.failed', {}).kind).toBe('ignored');
  });

  it('finds the subscription code wherever Paystack put it', () => {
    // Some payloads carry it at the top level, others nest it.
    expect(
      parse('charge.success', { subscription_code: 'SUB_A' }).subscriptionId
    ).toBe('SUB_A');
    expect(
      parse('charge.success', { subscription: { subscription_code: 'SUB_B' } })
        .subscriptionId
    ).toBe('SUB_B');
  });

  it('survives a payload with nothing in it', () => {
    const result = parse('charge.success', {});
    expect(result.kind).toBe('payment_succeeded');
    expect(result.amount).toBeUndefined();
    expect(result.vendorId).toBeUndefined();
  });

  it('ignores an unparseable date rather than storing Invalid Date', () => {
    const result = parse('subscription.create', {
      next_payment_date: 'not a date',
    });
    expect(result.nextPaymentDate).toBeUndefined();
  });
});
