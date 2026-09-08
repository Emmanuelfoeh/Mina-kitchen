import { createHmac, timingSafeEqual } from 'node:crypto';

import type {
  BillingCustomer,
  BillingProvider,
  CheckoutSession,
  NormalisedEvent,
  ProviderPlan,
} from '@/lib/billing/provider';
import { logger } from '@/lib/logger';

/**
 * Paystack, over its REST API.
 *
 * No SDK: Paystack is plain JSON over HTTPS with an HMAC-signed webhook, and
 * a dependency here would buy nothing but a supply-chain surface on the one
 * part of the system that moves money.
 *
 * Two Paystack specifics worth knowing before changing anything here:
 *
 *  - **Amounts are integers in the currency's minor unit** — kobo for NGN,
 *    pesewas for GHS. They are passed and returned that way, and stored that
 *    way, so nothing ever rounds.
 *  - **Webhooks are signed with HMAC-SHA512, not SHA-256**, keyed with the
 *    *secret* key, over the exact raw body. Parsing the body before hashing it
 *    is the classic way to make every signature fail.
 */

const API = 'https://api.paystack.co';

interface PaystackResponse<T> {
  status: boolean;
  message: string;
  data: T;
}

export class PaystackProvider implements BillingProvider {
  readonly name = 'paystack';

  private readonly secretKey: string;

  constructor(secretKey = process.env.PAYSTACK_SECRET_KEY ?? '') {
    this.secretKey = secretKey;
  }

  get isConfigured(): boolean {
    return this.secretKey.length > 0;
  }

  private async call<T>(
    path: string,
    init?: { method?: string; body?: unknown }
  ): Promise<T | null> {
    if (!this.isConfigured) {
      throw new Error('PAYSTACK_SECRET_KEY is not set');
    }

    try {
      const response = await fetch(`${API}${path}`, {
        method: init?.method ?? 'GET',
        headers: {
          Authorization: `Bearer ${this.secretKey}`,
          'Content-Type': 'application/json',
        },
        body: init?.body ? JSON.stringify(init.body) : undefined,
        // Never cached: these are money operations, and a stale "subscription
        // is active" is exactly the answer that must not be reused.
        cache: 'no-store',
      });

      const payload = (await response.json()) as PaystackResponse<T>;

      if (!response.ok || !payload.status) {
        logger.error('paystack.request_failed', {
          path,
          httpStatus: response.status,
          message: payload?.message,
        });
        return null;
      }

      return payload.data;
    } catch (error) {
      logger.error('paystack.request_error', {
        path,
        error: error instanceof Error ? error.message : String(error),
      });
      return null;
    }
  }

  async ensureCustomer(input: {
    vendorId: string;
    email: string;
    name: string;
  }): Promise<BillingCustomer> {
    // Paystack treats customer creation as idempotent on email: posting an
    // address it already knows returns the existing customer rather than
    // erroring, so there is no find-then-create race to lose.
    const data = await this.call<{ customer_code: string }>('/customer', {
      method: 'POST',
      body: {
        email: input.email,
        first_name: input.name,
        metadata: { vendorId: input.vendorId },
      },
    });

    if (!data?.customer_code) {
      throw new Error('Paystack did not return a customer code');
    }

    return { customerId: data.customer_code };
  }

  async startCheckout(input: {
    vendorId: string;
    email: string;
    planCode: string;
    callbackUrl: string;
  }): Promise<CheckoutSession> {
    const data = await this.call<{
      authorization_url: string;
      reference: string;
    }>('/transaction/initialize', {
      method: 'POST',
      body: {
        email: input.email,
        plan: input.planCode,
        callback_url: input.callbackUrl,
        // Round-tripped so the webhook can be attributed to a vendor without
        // matching on an email address that two vendors could share.
        metadata: { vendorId: input.vendorId },
      },
    });

    if (!data?.authorization_url) {
      throw new Error('Paystack did not return a checkout URL');
    }

    return { url: data.authorization_url, reference: data.reference };
  }

  async manageUrl(input: {
    subscriptionId: string;
    emailToken?: string;
  }): Promise<string | null> {
    const data = await this.call<{ link: string }>(
      `/subscription/${input.subscriptionId}/manage/link`
    );
    return data?.link ?? null;
  }

  async cancelSubscription(input: {
    subscriptionId: string;
    emailToken?: string;
  }): Promise<void> {
    if (!input.emailToken) {
      // Paystack will not disable a subscription on the code alone. Saying so
      // beats a silent no-op that leaves the vendor being charged.
      throw new Error(
        'Paystack needs the subscription email token to cancel; none is stored for this vendor.'
      );
    }

    const data = await this.call<unknown>('/subscription/disable', {
      method: 'POST',
      body: { code: input.subscriptionId, token: input.emailToken },
    });

    if (data === null) {
      throw new Error('Paystack refused the cancellation');
    }
  }

  async getPlan(planCode: string): Promise<ProviderPlan | null> {
    const data = await this.call<{
      plan_code: string;
      name: string;
      amount: number;
      currency: string;
      interval: string;
    }>(`/plan/${planCode}`);

    if (!data) return null;

    return {
      planCode: data.plan_code,
      name: data.name,
      amount: data.amount,
      currency: data.currency,
      interval: data.interval,
    };
  }

  verifyWebhook(rawBody: string, signature: string | null): boolean {
    if (!signature || !this.isConfigured) return false;

    const expected = createHmac('sha512', this.secretKey)
      .update(rawBody, 'utf8')
      .digest('hex');

    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(signature, 'utf8');
    // Length is checked first because timingSafeEqual throws on a mismatch,
    // and a thrown error here would read as a server fault rather than a
    // rejected signature.
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  }

  parseEvent(rawBody: string): NormalisedEvent {
    const body = JSON.parse(rawBody) as {
      event: string;
      data: Record<string, unknown>;
    };

    const data = body.data ?? {};
    const customer = data.customer as { customer_code?: string } | undefined;
    const subscription = data.subscription as
      | { subscription_code?: string; email_token?: string }
      | undefined;
    const metadata = data.metadata as { vendorId?: string } | undefined;

    const common = {
      rawType: body.event,
      customerId: customer?.customer_code,
      subscriptionId:
        (data.subscription_code as string | undefined) ??
        subscription?.subscription_code,
      emailToken:
        (data.email_token as string | undefined) ?? subscription?.email_token,
      reference: data.reference as string | undefined,
      amount: typeof data.amount === 'number' ? data.amount : undefined,
      currency: data.currency as string | undefined,
      vendorId: metadata?.vendorId,
      nextPaymentDate: toDate(data.next_payment_date),
      periodStart: toDate(data.period_start),
      periodEnd: toDate(data.period_end),
    };

    switch (body.event) {
      case 'charge.success':
        return {
          ...common,
          kind: 'payment_succeeded',
          paidAt: toDate(data.paid_at) ?? new Date(),
        };

      // A subscription renewal that was paid. Paystack reports the outcome on
      // the invoice, so `paid: false` here is a failure, not an update to
      // ignore.
      case 'invoice.update':
        return {
          ...common,
          kind: data.paid === true ? 'payment_succeeded' : 'payment_failed',
          invoiceId: idOf(data),
          paidAt: toDate(data.paid_at),
        };

      case 'invoice.create':
        return { ...common, kind: 'invoice_raised', invoiceId: idOf(data) };

      case 'invoice.payment_failed':
        return { ...common, kind: 'payment_failed', invoiceId: idOf(data) };

      case 'subscription.create':
        return { ...common, kind: 'subscription_created' };

      // `not_renew` is a cancellation that has not taken effect yet: the
      // vendor keeps what they paid for until the period ends.
      case 'subscription.disable':
      case 'subscription.not_renew':
        return { ...common, kind: 'subscription_cancelled' };

      default:
        // Everything else is recorded and ignored: Paystack sends events this
        // system has no opinion about, and reacting to an unrecognised one is
        // how a subscription gets cancelled by a transfer notification.
        return { ...common, kind: 'ignored' };
    }
  }

  async verifyTransaction(reference: string) {
    const data = await this.call<{
      status: string;
      amount: number;
      currency: string;
      paid_at?: string;
    }>(`/transaction/verify/${encodeURIComponent(reference)}`);

    if (!data) return null;

    return {
      status: transactionStatus(data.status),
      amount: data.amount,
      currency: data.currency,
      paidAt: toDate(data.paid_at),
    };
  }
}

function toDate(value: unknown): Date | undefined {
  if (typeof value !== 'string' || !value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** Paystack reports a few outcomes; anything unfamiliar is treated as pending. */
function transactionStatus(value: unknown): 'success' | 'failed' | 'pending' {
  if (value === 'success') return 'success';
  if (value === 'failed') return 'failed';
  return 'pending';
}

function idOf(data: Record<string, unknown>): string | undefined {
  const id = data.id ?? data.invoice_code;
  // Only a primitive is a usable identifier. Stringifying an object here
  // would key every invoice on '[object Object]' — one row, silently
  // overwritten by every subsequent event.
  if (typeof id === 'string') return id;
  if (typeof id === 'number') return String(id);
  return undefined;
}
