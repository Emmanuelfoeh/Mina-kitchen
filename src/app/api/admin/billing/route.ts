import { NextResponse, type NextRequest } from 'next/server';

import { AuditAction, recordAudit } from '@/lib/audit';
import { getBillingProvider, isBillingLive, planCodeFor } from '@/lib/billing';
import { PLANS } from '@/lib/plans';
import { withVendor } from '@/lib/request-context';
import { vendorAccess } from '@/lib/vendor-access';

/**
 * The vendor's own billing state.
 *
 * Prices come from the provider rather than a table here: the provider is what
 * actually charges the card, and a price duplicated in this codebase would
 * eventually be the wrong one on the page while the right one came out of the
 * bank account.
 */
export const GET = withVendor(
  { capability: 'billing:manage' },
  async (_request: NextRequest, { db, vendor }) => {
    const record = await db.vendor.findFirst({ where: { id: vendor.id } });
    if (!record) {
      return NextResponse.json({ error: 'Vendor not found' }, { status: 404 });
    }

    const provider = getBillingProvider();
    const live = isBillingLive();

    const invoices = await db.invoice.findMany({
      where: {},
      orderBy: { createdAt: 'desc' },
      take: 12,
    });

    // Only offer plans this deployment can actually sell.
    const annual = record.billingCycle === 'ANNUAL';
    const purchasable = await Promise.all(
      (['STARTER', 'PROFESSIONAL', 'ENTERPRISE'] as const).map(async plan => {
        const planCode = planCodeFor(plan, annual);
        if (!planCode || !live) {
          return { plan, label: PLANS[plan].label, price: null };
        }
        const details = await provider.getPlan(planCode);
        return {
          plan,
          label: PLANS[plan].label,
          price: details
            ? {
                amount: details.amount,
                currency: details.currency,
                interval: details.interval,
              }
            : null,
        };
      })
    );

    let manageUrl: string | null = null;
    if (live && record.billingSubscriptionId) {
      manageUrl = await provider.manageUrl({
        subscriptionId: record.billingSubscriptionId,
        emailToken: record.billingEmailToken ?? undefined,
      });
    }

    const access = vendorAccess(record);

    return NextResponse.json({
      success: true,
      data: {
        billingLive: live,
        provider: live ? provider.name : null,
        plan: record.plan,
        planLabel: PLANS[record.plan].label,
        status: record.status,
        billingCycle: record.billingCycle,
        trialEndsAt: record.trialEndsAt,
        periodEndsAt: record.billingPeriodEndsAt,
        gracePeriodEndsAt: record.gracePeriodEndsAt,
        cancelAt: record.billingCancelAt,
        hasSubscription: !!record.billingSubscriptionId,
        // What the diner currently sees, so the page can explain the
        // consequence of an unpaid invoice rather than just naming a status.
        storefrontOpen: access.storefront,
        banner: access.banner,
        manageUrl,
        plans: purchasable,
        invoices: invoices.map(invoice => ({
          id: invoice.id,
          amount: invoice.amount,
          currency: invoice.currency,
          status: invoice.status,
          paidAt: invoice.paidAt,
          periodStart: invoice.periodStart,
          periodEnd: invoice.periodEnd,
          createdAt: invoice.createdAt,
        })),
      },
    });
  }
);

/** DELETE — cancel the subscription at the end of the paid period. */
export const DELETE = withVendor(
  { capability: 'billing:manage' },
  async (request: NextRequest, { db, vendor, actor }) => {
    const record = await db.vendor.findFirst({ where: { id: vendor.id } });

    if (!record?.billingSubscriptionId) {
      return NextResponse.json(
        { error: 'There is no active subscription to cancel.' },
        { status: 409 }
      );
    }

    try {
      await getBillingProvider().cancelSubscription({
        subscriptionId: record.billingSubscriptionId,
        emailToken: record.billingEmailToken ?? undefined,
      });
    } catch (error) {
      console.error('Billing cancel error:', error);
      return NextResponse.json(
        { error: 'Could not cancel the subscription with the provider.' },
        { status: 502 }
      );
    }

    // Access runs to the end of what they paid for. The provider will also
    // send a cancellation webhook; both paths set the same field, and the
    // sweep is what eventually closes the account.
    const cancelAt = record.billingPeriodEndsAt ?? new Date();
    await db.vendor.update({
      where: { id: vendor.id },
      data: { billingCancelAt: cancelAt },
    });

    await recordAudit({
      action: AuditAction.BillingSubscriptionCancelled,
      actor,
      request,
      vendor: { id: vendor.id, subdomain: vendor.subdomain },
      target: { type: 'Vendor', id: vendor.id, label: vendor.name },
      after: { billingCancelAt: cancelAt, requestedByVendor: true },
    });

    return NextResponse.json({
      success: true,
      data: { cancelAt },
      message: `Your subscription will end on ${cancelAt.toDateString()}.`,
    });
  }
);
