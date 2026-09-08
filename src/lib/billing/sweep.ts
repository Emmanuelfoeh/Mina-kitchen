import type { VendorStatus } from '@prisma/client';

import { AuditAction, recordAudit, type AuditActor } from '@/lib/audit';
import { db } from '@/lib/db';
import { logger } from '@/lib/logger';
import { canTransition } from '@/lib/vendor-status';

/**
 * The transitions nothing else will make.
 *
 * Every other status change is caused by something happening — someone
 * verifies an email, a payment succeeds, an operator suspends an account.
 * These three are caused by a date *passing*, and no request arrives to notice
 * it. Without this, a trial that ends unpaid stays TRIALING forever and the
 * vendor keeps their storefront closed but their account alive; a grace period
 * quietly never expires.
 *
 * Idempotent and safe to run repeatedly: each rule selects only vendors that
 * have not already moved, and each transition is checked against the status
 * machine. Run it from cron — `pnpm billing:sweep`.
 */

const SYSTEM_ACTOR: AuditActor = { id: null, email: null, role: null };

export interface SweepResult {
  trialExpired: string[];
  graceExpired: string[];
  cancellationTookEffect: string[];
}

export async function runBillingSweep(
  now: Date = new Date()
): Promise<SweepResult> {
  const result: SweepResult = {
    trialExpired: [],
    graceExpired: [],
    cancellationTookEffect: [],
  };

  // 1. Trials that ran out without anyone paying.
  //
  // A vendor with a subscription is excluded even if `trialEndsAt` has passed:
  // they converted, and the payment webhook has already moved them.
  const lapsedTrials = await db.vendor.findMany({
    where: {
      status: 'TRIALING',
      trialEndsAt: { lt: now },
      billingSubscriptionId: null,
    },
    select: { id: true, name: true, subdomain: true, status: true },
  });

  for (const vendor of lapsedTrials) {
    if (await suspend(vendor, 'Trial ended without a subscription', now)) {
      result.trialExpired.push(vendor.id);
      await audit(vendor, AuditAction.BillingTrialExpired, {
        reason: 'trial_expired',
      });
    }
  }

  // 2. Grace periods that ran out. The card was never fixed.
  const lapsedGrace = await db.vendor.findMany({
    where: { status: 'PAST_DUE', gracePeriodEndsAt: { lt: now } },
    select: { id: true, name: true, subdomain: true, status: true },
  });

  for (const vendor of lapsedGrace) {
    if (
      await suspend(vendor, 'Payment failed and the grace period ended', now)
    ) {
      result.graceExpired.push(vendor.id);
      await audit(vendor, AuditAction.BillingGraceExpired, {
        reason: 'payment_failed',
      });
    }
  }

  // 3. Cancellations reaching the date the vendor had paid through.
  const cancelled = await db.vendor.findMany({
    where: {
      billingCancelAt: { lt: now },
      status: { in: ['ACTIVE', 'TRIALING', 'PAST_DUE'] },
    },
    select: { id: true, name: true, subdomain: true, status: true },
  });

  for (const vendor of cancelled) {
    if (await suspend(vendor, 'Subscription cancelled', now)) {
      result.cancellationTookEffect.push(vendor.id);
      await audit(vendor, AuditAction.BillingSubscriptionCancelled, {
        reason: 'subscription_cancelled',
      });
    }
  }

  const total =
    result.trialExpired.length +
    result.graceExpired.length +
    result.cancellationTookEffect.length;

  if (total > 0) {
    logger.info('billing.sweep', {
      trialExpired: result.trialExpired.length,
      graceExpired: result.graceExpired.length,
      cancellationTookEffect: result.cancellationTookEffect.length,
    });
  }

  return result;
}

/**
 * Suspended, never cancelled.
 *
 * Cancellation is terminal and closes the vendor's own admin with it. Nothing
 * automatic should do that — an unpaid invoice is a conversation, and the
 * vendor needs to be able to log in and settle it. Ending the relationship
 * stays a decision a person makes.
 */
async function suspend(
  vendor: { id: string; status: VendorStatus },
  reason: string,
  now: Date
): Promise<boolean> {
  if (!canTransition(vendor.status, 'SUSPENDED')) return false;

  // Conditional on the status we read, so a payment landing mid-sweep wins
  // rather than being trampled by a decision made a moment earlier.
  const changed = await db.vendor.updateMany({
    where: { id: vendor.id, status: vendor.status },
    data: {
      status: 'SUSPENDED',
      suspendedAt: now,
      suspendedReason: reason,
    },
  });

  return changed.count > 0;
}

async function audit(
  vendor: { id: string; name: string; subdomain: string; status: VendorStatus },
  action: (typeof AuditAction)[keyof typeof AuditAction],
  after: Record<string, unknown>
) {
  await recordAudit({
    action,
    actor: SYSTEM_ACTOR,
    vendor: { id: vendor.id, subdomain: vendor.subdomain },
    target: { type: 'Vendor', id: vendor.id, label: vendor.name },
    before: { status: vendor.status },
    after: { status: 'SUSPENDED', ...after },
  });
}
