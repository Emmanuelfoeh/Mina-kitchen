import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { AuditAction, recordAudit } from '@/lib/audit';
import { getBillingProvider, planCodeFor } from '@/lib/billing';
import { withVendor } from '@/lib/request-context';
import { getRequestBaseUrl } from '@/lib/vendor-metadata';

/**
 * Start a subscription.
 *
 * Returns somewhere to send the vendor rather than taking a card: no card
 * details reach this system at any point, which is the single biggest
 * reduction in what a breach here could cost.
 */
const checkoutSchema = z.object({
  plan: z.enum(['STARTER', 'PROFESSIONAL', 'ENTERPRISE']),
  annual: z.boolean().default(false),
});

export const POST = withVendor(
  { capability: 'billing:manage' },
  async (request: NextRequest, { db, vendor, user, actor }) => {
    const provider = getBillingProvider();

    if (!provider.isConfigured || provider.name === 'fake') {
      return NextResponse.json(
        {
          error: 'Billing is not set up for this platform yet.',
          reason: 'billing_not_configured',
        },
        { status: 503 }
      );
    }

    try {
      const { plan, annual } = checkoutSchema.parse(await request.json());

      const planCode = planCodeFor(plan, annual);
      if (!planCode) {
        // A missing plan code is a deployment mistake, not a vendor mistake.
        return NextResponse.json(
          {
            error: 'That plan is not available for purchase right now.',
            reason: 'plan_not_configured',
          },
          { status: 503 }
        );
      }

      const record = await db.vendor.findFirst({ where: { id: vendor.id } });
      if (!record) {
        return NextResponse.json(
          { error: 'Vendor not found' },
          { status: 404 }
        );
      }

      // The provider-side customer is created once and reused, so a vendor
      // does not accumulate a customer record per checkout attempt.
      let customerId = record.billingCustomerId;
      if (!customerId) {
        const customer = await provider.ensureCustomer({
          vendorId: vendor.id,
          email: record.businessEmail,
          name: record.name,
        });
        customerId = customer.customerId;
        await db.vendor.update({
          where: { id: vendor.id },
          data: {
            billingCustomerId: customerId,
            billingProvider: provider.name,
          },
        });
      }

      const session = await provider.startCheckout({
        vendorId: vendor.id,
        email: record.businessEmail,
        plan,
        planCode,
        callbackUrl: new URL(
          '/admin/settings/billing?checkout=done',
          await getRequestBaseUrl()
        ).toString(),
      });

      await recordAudit({
        action: AuditAction.BillingCheckoutStarted,
        actor,
        request,
        vendor: { id: vendor.id, subdomain: vendor.subdomain },
        target: { type: 'Vendor', id: vendor.id, label: vendor.name },
        after: { plan, annual, reference: session.reference, by: user.email },
      });

      return NextResponse.json({
        success: true,
        data: { url: session.url, reference: session.reference },
      });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return NextResponse.json(
          { error: 'Validation failed', details: error.issues },
          { status: 400 }
        );
      }

      console.error('Billing checkout error:', error);
      return NextResponse.json(
        { error: 'Could not start checkout' },
        { status: 500 }
      );
    }
  }
);
