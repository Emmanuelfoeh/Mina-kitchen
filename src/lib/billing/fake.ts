import { createHmac, timingSafeEqual } from 'node:crypto';

import type {
  BillingCustomer,
  BillingProvider,
  CheckoutSession,
  NormalisedEvent,
  ProviderPlan,
} from '@/lib/billing/provider';

/**
 * A billing provider that does not bill anybody.
 *
 * Used in tests, and as the default when no provider is configured — so a
 * developer running this locally, or a deployment that has not connected
 * Paystack yet, gets a system that says "billing is not set up" rather than
 * one that crashes on the first request to a billing page.
 *
 * It implements the same webhook signature scheme, so the webhook route's
 * verification, idempotency and status transitions are all exercised for real
 * in tests. What is faked is the network and the money, not the contract.
 */
export class FakeBillingProvider implements BillingProvider {
  readonly name = 'fake';

  /** Recorded calls, so tests can assert what the app asked the provider to do. */
  readonly calls: Array<{ method: string; input: unknown }> = [];

  private plans = new Map<string, ProviderPlan>();
  private cancelled = new Set<string>();

  constructor(private readonly secret = 'test-secret') {}

  /** Configured on purpose: the whole point is to exercise the real paths. */
  get isConfigured(): boolean {
    return true;
  }

  seedPlan(plan: ProviderPlan): void {
    this.plans.set(plan.planCode, plan);
  }

  wasCancelled(subscriptionId: string): boolean {
    return this.cancelled.has(subscriptionId);
  }

  async ensureCustomer(input: {
    vendorId: string;
    email: string;
    name: string;
  }): Promise<BillingCustomer> {
    this.calls.push({ method: 'ensureCustomer', input });
    return { customerId: `CUS_${input.vendorId.slice(-8)}` };
  }

  async startCheckout(input: {
    vendorId: string;
    planCode: string;
    callbackUrl: string;
  }): Promise<CheckoutSession> {
    this.calls.push({ method: 'startCheckout', input });
    const reference = `ref_${input.vendorId.slice(-8)}`;
    return {
      url: `https://checkout.test/${reference}`,
      reference,
    };
  }

  async manageUrl(input: { subscriptionId: string }): Promise<string | null> {
    this.calls.push({ method: 'manageUrl', input });
    return `https://manage.test/${input.subscriptionId}`;
  }

  async cancelSubscription(input: {
    subscriptionId: string;
    emailToken?: string;
  }): Promise<void> {
    this.calls.push({ method: 'cancelSubscription', input });
    this.cancelled.add(input.subscriptionId);
  }

  async getPlan(planCode: string): Promise<ProviderPlan | null> {
    return this.plans.get(planCode) ?? null;
  }

  /** The same HMAC-SHA512 scheme Paystack uses, so tests sign real bodies. */
  sign(rawBody: string): string {
    return createHmac('sha512', this.secret)
      .update(rawBody, 'utf8')
      .digest('hex');
  }

  verifyWebhook(rawBody: string, signature: string | null): boolean {
    if (!signature) return false;
    const a = Buffer.from(this.sign(rawBody), 'utf8');
    const b = Buffer.from(signature, 'utf8');
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  }

  parseEvent(rawBody: string): NormalisedEvent {
    // Test bodies are already written in the normalised vocabulary, so the
    // fake does not re-implement Paystack's mapping — `paystack.ts` has its
    // own tests for that.
    const body = JSON.parse(rawBody) as NormalisedEvent & { rawType?: string };
    return {
      ...body,
      rawType: body.rawType ?? body.kind,
      paidAt: body.paidAt ? new Date(body.paidAt) : undefined,
      periodEnd: body.periodEnd ? new Date(body.periodEnd) : undefined,
      nextPaymentDate: body.nextPaymentDate
        ? new Date(body.nextPaymentDate)
        : undefined,
    };
  }

  async verifyTransaction(reference: string) {
    this.calls.push({ method: 'verifyTransaction', input: { reference } });
    // Whatever the webhook claimed, the "provider" confirms it. Tests that
    // need a disagreement override this.
    return {
      status: 'success' as const,
      amount: 500_000,
      currency: 'NGN',
      paidAt: new Date(),
    };
  }
}
