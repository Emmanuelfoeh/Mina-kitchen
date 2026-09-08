import { createHash } from 'node:crypto';

import type { Vendor, VendorStatus } from '@prisma/client';

import { AuditAction, recordAudit, type AuditActor } from '@/lib/audit';
import { getBillingProvider } from '@/lib/billing';
import type { NormalisedEvent } from '@/lib/billing/provider';
import { db } from '@/lib/db';
import { logger } from '@/lib/logger';
import { canTransition } from '@/lib/vendor-status';

/**
 * Turning provider events into account state.
 *
 * Three things this has to get right, and each of them is a way to lose a
 * customer if it does not:
 *
 *  - **Idempotency.** Providers retry. A retried "payment failed" processed
 *    twice can suspend a vendor who has since paid.
 *  - **Legal transitions only.** The status machine in `vendor-status.ts` is
 *    the authority. A webhook that would make an impossible move is logged and
 *    dropped, not forced — and not retried forever by answering non-2xx.
 *  - **Grace before suspension.** A failed card is a card problem, not a
 *    reason to close a restaurant's storefront mid-service.
 */

/** How long a vendor keeps selling after a failed renewal. */
export const GRACE_DAYS = 7;

/**
 * The audit actor for anything the provider caused.
 *
 * Not null: "who suspended this vendor" should answer "the billing provider,
 * on this event", not shrug.
 */
const SYSTEM_ACTOR: AuditActor = {
  id: null,
  email: null,
  role: null,
};

export function eventKeyFor(rawBody: string): string {
  return createHash('sha256').update(rawBody, 'utf8').digest('hex');
}

export interface WebhookOutcome {
  status: 'accepted' | 'duplicate' | 'ignored' | 'unknown_vendor' | 'invalid';
  eventType?: string;
  vendorId?: string;
}

/**
 * The whole webhook pipeline: verify, deduplicate, attribute, apply.
 *
 * Returns rather than throws for every expected outcome, because the response
 * code decides whether the provider retries — and asking a provider to retry
 * an event we will never be able to process is a queue that never drains.
 */
export async function handleWebhook(
  rawBody: string,
  signature: string | null,
  request?: Request
): Promise<WebhookOutcome> {
  const provider = getBillingProvider();

  if (!provider.verifyWebhook(rawBody, signature)) {
    logger.error('billing.webhook_bad_signature', { provider: provider.name });
    return { status: 'invalid' };
  }

  const eventKey = eventKeyFor(rawBody);

  let event: NormalisedEvent;
  try {
    event = provider.parseEvent(rawBody);
  } catch {
    logger.error('billing.webhook_unparseable', { provider: provider.name });
    return { status: 'invalid' };
  }

  // The unique index is what actually deduplicates: two concurrent
  // redeliveries both pass a "have we seen this?" read, and only one can win
  // the insert.
  try {
    await db.billingEvent.create({
      data: {
        eventKey,
        provider: provider.name,
        type: event.rawType,
        payload: JSON.parse(rawBody),
      },
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      logger.info('billing.webhook_duplicate', { type: event.rawType });
      return { status: 'duplicate', eventType: event.rawType };
    }
    throw error;
  }

  const vendor = await findVendor(event);

  if (!vendor) {
    // Accepted and recorded, but there is nobody to apply it to. Answering
    // non-2xx would make the provider retry an event that can never land.
    await finish(eventKey, null, null);
    logger.error('billing.webhook_unknown_vendor', {
      type: event.rawType,
      customerId: event.customerId,
      subscriptionId: event.subscriptionId,
    });
    return { status: 'unknown_vendor', eventType: event.rawType };
  }

  try {
    const applied = await applyEvent(vendor, event, request);
    await finish(eventKey, vendor.id, null);
    return {
      status: applied ? 'accepted' : 'ignored',
      eventType: event.rawType,
      vendorId: vendor.id,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await finish(eventKey, vendor.id, message);
    throw error;
  }
}

async function finish(
  eventKey: string,
  vendorId: string | null,
  error: string | null
) {
  await db.billingEvent.update({
    where: { eventKey },
    data: { processedAt: new Date(), vendorId, error },
  });
}

/**
 * Which vendor an event belongs to.
 *
 * The metadata we sent at checkout is tried first: it is the only identifier
 * we chose ourselves. Matching on an email address is deliberately not an
 * option — diner accounts are per-vendor, so two vendors can legitimately
 * share one.
 */
async function findVendor(event: NormalisedEvent) {
  if (event.vendorId) {
    const byMetadata = await db.vendor.findUnique({
      where: { id: event.vendorId },
    });
    if (byMetadata) return byMetadata;
  }

  if (event.subscriptionId) {
    const bySubscription = await db.vendor.findFirst({
      where: { billingSubscriptionId: event.subscriptionId },
    });
    if (bySubscription) return bySubscription;
  }

  if (event.customerId) {
    return db.vendor.findFirst({
      where: { billingCustomerId: event.customerId },
    });
  }

  return null;
}

/** Returns whether the event changed anything. */
async function applyEvent(
  vendor: Vendor,
  event: NormalisedEvent,
  request?: Request
): Promise<boolean> {
  switch (event.kind) {
    case 'payment_succeeded':
      return applyPaymentSucceeded(vendor, event, request);
    case 'payment_failed':
      return applyPaymentFailed(vendor, event, request);
    case 'subscription_created':
      return applySubscriptionCreated(vendor, event, request);
    case 'subscription_cancelled':
      return applySubscriptionCancelled(vendor, event, request);
    case 'invoice_raised':
      await upsertInvoice(vendor, event, 'PENDING');
      return true;
    default:
      return false;
  }
}

async function applyPaymentSucceeded(
  vendor: Vendor,
  event: NormalisedEvent,
  request?: Request
): Promise<boolean> {
  const provider = getBillingProvider();

  // The webhook says it was paid; the API is asked to confirm before anyone's
  // account changes state. A body that somehow passed the signature check
  // still cannot grant value on its own.
  if (event.reference) {
    const confirmed = await provider.verifyTransaction(event.reference);
    if (confirmed?.status !== 'success') {
      logger.error('billing.payment_unconfirmed', {
        vendorId: vendor.id,
        reference: event.reference,
        reported: confirmed?.status ?? 'unknown',
      });
      return false;
    }
    event = {
      ...event,
      amount: confirmed.amount,
      currency: confirmed.currency,
    };
  }

  await upsertInvoice(vendor, event, 'PAID');

  const paidThrough = event.nextPaymentDate ?? event.periodEnd ?? null;
  const target: VendorStatus = 'ACTIVE';

  const data: Record<string, unknown> = {
    billingProvider: provider.name,
    billingPeriodEndsAt: paidThrough,
    // Paid: the arrears are over, and a cancellation that was pending is
    // plainly no longer what they want.
    gracePeriodEndsAt: null,
    billingCancelAt: null,
    ...(event.subscriptionId
      ? { billingSubscriptionId: event.subscriptionId }
      : {}),
    ...(event.emailToken ? { billingEmailToken: event.emailToken } : {}),
    ...(event.customerId ? { billingCustomerId: event.customerId } : {}),
  };

  const moved = canTransition(vendor.status, target);
  if (moved) {
    data.status = target;
    data.suspendedAt = null;
    data.suspendedReason = null;
  } else {
    logger.error('billing.transition_refused', {
      vendorId: vendor.id,
      from: vendor.status,
      to: target,
    });
  }

  await db.vendor.update({ where: { id: vendor.id }, data });

  await recordAudit({
    action: moved
      ? AuditAction.VendorStatusChanged
      : AuditAction.BillingPaymentSucceeded,
    actor: SYSTEM_ACTOR,
    request,
    vendor: { id: vendor.id, subdomain: vendor.subdomain },
    target: { type: 'Vendor', id: vendor.id, label: vendor.name },
    before: { status: vendor.status },
    after: {
      status: moved ? target : vendor.status,
      billingPeriodEndsAt: paidThrough,
      amount: event.amount,
      currency: event.currency,
      via: event.rawType,
    },
  });

  return true;
}

async function applyPaymentFailed(
  vendor: Vendor,
  event: NormalisedEvent,
  request?: Request
): Promise<boolean> {
  await upsertInvoice(vendor, event, 'FAILED');

  // A grace period, not a shutdown. The vendor keeps selling — the access
  // table serves PAST_DUE with a banner — and the sweep suspends them only if
  // this passes unpaid.
  const gracePeriodEndsAt =
    vendor.gracePeriodEndsAt ??
    new Date(Date.now() + GRACE_DAYS * 24 * 60 * 60 * 1000);

  const target: VendorStatus = 'PAST_DUE';
  const moved = canTransition(vendor.status, target);

  await db.vendor.update({
    where: { id: vendor.id },
    data: {
      gracePeriodEndsAt,
      ...(moved ? { status: target } : {}),
    },
  });

  if (!moved) {
    logger.error('billing.transition_refused', {
      vendorId: vendor.id,
      from: vendor.status,
      to: target,
    });
  }

  await recordAudit({
    action: moved
      ? AuditAction.VendorStatusChanged
      : AuditAction.BillingPaymentFailed,
    actor: SYSTEM_ACTOR,
    request,
    vendor: { id: vendor.id, subdomain: vendor.subdomain },
    target: { type: 'Vendor', id: vendor.id, label: vendor.name },
    before: { status: vendor.status },
    after: {
      status: moved ? target : vendor.status,
      gracePeriodEndsAt,
      via: event.rawType,
    },
  });

  return true;
}

async function applySubscriptionCreated(
  vendor: Vendor,
  event: NormalisedEvent,
  request?: Request
): Promise<boolean> {
  await db.vendor.update({
    where: { id: vendor.id },
    data: {
      billingProvider: getBillingProvider().name,
      billingSubscriptionId:
        event.subscriptionId ?? vendor.billingSubscriptionId,
      // Without this Paystack will not let the vendor cancel later.
      billingEmailToken: event.emailToken ?? vendor.billingEmailToken,
      billingCustomerId: event.customerId ?? vendor.billingCustomerId,
      billingPeriodEndsAt: event.nextPaymentDate ?? vendor.billingPeriodEndsAt,
      billingCancelAt: null,
    },
  });

  await recordAudit({
    action: AuditAction.BillingSubscriptionCreated,
    actor: SYSTEM_ACTOR,
    request,
    vendor: { id: vendor.id, subdomain: vendor.subdomain },
    target: { type: 'Vendor', id: vendor.id, label: vendor.name },
    after: {
      subscriptionId: event.subscriptionId,
      nextPaymentDate: event.nextPaymentDate,
    },
  });

  return true;
}

async function applySubscriptionCancelled(
  vendor: Vendor,
  event: NormalisedEvent,
  request?: Request
): Promise<boolean> {
  // Cancelling is not the same as ending. They have paid to a date, and they
  // keep what they paid for; the sweep closes the account when it arrives.
  const endsAt =
    event.nextPaymentDate ??
    vendor.billingPeriodEndsAt ??
    event.periodEnd ??
    new Date();

  await db.vendor.update({
    where: { id: vendor.id },
    data: { billingCancelAt: endsAt },
  });

  await recordAudit({
    action: AuditAction.BillingSubscriptionCancelled,
    actor: SYSTEM_ACTOR,
    request,
    vendor: { id: vendor.id, subdomain: vendor.subdomain },
    target: { type: 'Vendor', id: vendor.id, label: vendor.name },
    after: { billingCancelAt: endsAt, via: event.rawType },
  });

  return true;
}

async function upsertInvoice(
  vendor: Vendor,
  event: NormalisedEvent,
  status: 'PENDING' | 'PAID' | 'FAILED'
): Promise<void> {
  // Not every provider event carries an invoice id — a one-off charge has only
  // a reference. Either identifies the row; without both there is nothing
  // stable to key on and a redelivery would duplicate the record.
  const providerInvoiceId = event.invoiceId ?? event.reference;
  if (!providerInvoiceId) return;

  const data = {
    provider: getBillingProvider().name,
    reference: event.reference ?? null,
    amount: event.amount ?? 0,
    currency: event.currency ?? 'NGN',
    status,
    periodStart: event.periodStart ?? null,
    periodEnd: event.periodEnd ?? null,
    paidAt: status === 'PAID' ? (event.paidAt ?? new Date()) : null,
    planAtIssue: vendor.plan,
    vendorId: vendor.id,
  };

  await db.invoice.upsert({
    where: { providerInvoiceId },
    create: { providerInvoiceId, ...data },
    update: data,
  });
}

function isUniqueViolation(error: unknown): boolean {
  return (
    !!error &&
    typeof error === 'object' &&
    'code' in error &&
    (error as { code?: string }).code === 'P2002'
  );
}
