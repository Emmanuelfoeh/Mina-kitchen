import type { VendorPlan } from '@prisma/client';

/**
 * The billing seam.
 *
 * Everything above this line — status transitions, dunning, invoices, the
 * billing screen — is written against this interface, and none of it knows
 * what Paystack is. That is not architecture for its own sake: a payment
 * provider is the single hardest dependency to test against, and an interface
 * means the whole billing pipeline can be exercised end to end against a fake
 * without an account, a key, or a network.
 *
 * It also means the day this platform sells outside West Africa, adding a
 * second provider is a new file rather than a search for every place that
 * assumed the first one.
 *
 * The rule the interface encodes: **the provider is the authority on money.**
 * Amounts, currencies and payment outcomes are read back from it, never
 * computed here — a number we derived ourselves would eventually disagree with
 * the vendor's bank statement, and the bank would be right.
 */

export interface BillingCustomer {
  customerId: string;
}

export interface CheckoutSession {
  /** Where to send the vendor to pay. */
  url: string;
  /** The provider's handle for this attempt, for reconciling the webhook. */
  reference: string;
}

export interface ProviderPlan {
  planCode: string;
  name: string;
  /** Minor units — kobo, pesewas, cents. Never a float. */
  amount: number;
  currency: string;
  interval: string;
}

export interface SubscriptionSnapshot {
  subscriptionId: string;
  status: string;
  /** Present once the provider knows when the next charge falls due. */
  nextPaymentDate?: Date;
  /** Needed by some providers to build a management link. */
  emailToken?: string;
}

/**
 * A provider event, normalised.
 *
 * The `kind` values are the vocabulary the rest of the system reacts to;
 * mapping a provider's own event names onto them is the adapter's job, so
 * `subscription.not_renew` versus `customer.subscription.updated` never leaks
 * into the status machine.
 */
export type BillingEventKind =
  | 'payment_succeeded'
  | 'payment_failed'
  | 'subscription_created'
  | 'subscription_cancelled'
  | 'invoice_raised'
  | 'ignored';

export interface NormalisedEvent {
  kind: BillingEventKind;
  /** The provider's own event name, kept for the audit trail. */
  rawType: string;
  customerId?: string;
  subscriptionId?: string;
  emailToken?: string;
  reference?: string;
  invoiceId?: string;
  /** Minor units — kobo, pesewas, cents. Never a float. */
  amount?: number;
  currency?: string;
  paidAt?: Date;
  periodStart?: Date;
  periodEnd?: Date;
  nextPaymentDate?: Date;
  /** The vendor id, when the adapter put one in the metadata on the way out. */
  vendorId?: string;
}

export interface BillingProvider {
  readonly name: string;

  /** Whether this provider is configured well enough to charge anyone. */
  readonly isConfigured: boolean;

  /** Find or create the provider-side customer for a vendor. */
  ensureCustomer(input: {
    vendorId: string;
    email: string;
    name: string;
  }): Promise<BillingCustomer>;

  /**
   * Begin a subscription. Returns somewhere to send the vendor.
   *
   * `vendorId` is round-tripped through the provider's metadata so the webhook
   * that comes back can be attributed without guessing from an email address.
   */
  startCheckout(input: {
    vendorId: string;
    email: string;
    plan: VendorPlan;
    planCode: string;
    callbackUrl: string;
  }): Promise<CheckoutSession>;

  /** Where the vendor manages their card and cancels. Null if unsupported. */
  manageUrl(input: {
    subscriptionId: string;
    emailToken?: string;
  }): Promise<string | null>;

  cancelSubscription(input: {
    subscriptionId: string;
    emailToken?: string;
  }): Promise<void>;

  /** The plan behind a code, so the UI shows the price actually charged. */
  getPlan(planCode: string): Promise<ProviderPlan | null>;

  /** Constant-time signature check over the raw request body. */
  verifyWebhook(rawBody: string, signature: string | null): boolean;

  /** Provider event → the vocabulary above. */
  parseEvent(rawBody: string): NormalisedEvent;

  /**
   * Ask the provider what really happened.
   *
   * A webhook says a payment succeeded; this confirms it against the API
   * before anyone's account changes state. A forged or replayed body that
   * somehow passed the signature check still cannot grant value.
   */
  verifyTransaction(reference: string): Promise<{
    status: 'success' | 'failed' | 'pending';
    /** Minor units — kobo, pesewas, cents. Never a float. */
    amount: number;
    currency: string;
    paidAt?: Date;
  } | null>;
}

/** Which provider plan code corresponds to a plan on a billing cycle. */
export function planCodeEnvKey(plan: VendorPlan, annual: boolean): string {
  return `PAYSTACK_PLAN_${plan}_${annual ? 'ANNUAL' : 'MONTHLY'}`;
}
