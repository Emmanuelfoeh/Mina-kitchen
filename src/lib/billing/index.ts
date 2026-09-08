import type { VendorPlan } from '@prisma/client';

import { FakeBillingProvider } from '@/lib/billing/fake';
import { PaystackProvider } from '@/lib/billing/paystack';
import type { BillingProvider } from '@/lib/billing/provider';

/**
 * Which provider this deployment uses.
 *
 * Falls back to the fake when nothing is configured, so a developer with no
 * Paystack keys gets a billing screen that says "not set up" rather than a
 * stack trace — and so the test suite never needs a network.
 */
let override: BillingProvider | null = null;

/** Tests only. Swaps the provider for the rest of the process. */
export function setBillingProvider(provider: BillingProvider | null): void {
  override = provider;
}

export function getBillingProvider(): BillingProvider {
  if (override) return override;

  const paystack = new PaystackProvider();
  if (paystack.isConfigured) return paystack;

  return new FakeBillingProvider();
}

/** Whether this deployment can actually take money. */
export function isBillingLive(): boolean {
  return getBillingProvider().name !== 'fake';
}

/**
 * The provider's plan code for a plan on a billing cycle.
 *
 * Read from the environment because plans are created in the provider's own
 * dashboard — the price, currency and interval live there, and duplicating
 * them here would create two answers to "what does Professional cost".
 */
export function planCodeFor(plan: VendorPlan, annual: boolean): string | null {
  const key = `PAYSTACK_PLAN_${plan}_${annual ? 'ANNUAL' : 'MONTHLY'}`;
  return process.env[key] || null;
}

export { FakeBillingProvider, PaystackProvider };
export type { BillingProvider };
