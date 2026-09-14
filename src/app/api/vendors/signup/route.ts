import bcrypt from 'bcryptjs';
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { AuditAction, recordAudit } from '@/lib/audit';
import { BCRYPT_COST } from '@/lib/auth';
import { db } from '@/lib/db';
import { issueEmailVerification } from '@/lib/email-verification';
import { logger } from '@/lib/logger';
import { SecurityHeaders, SecurityMiddleware } from '@/lib/security';
import {
  DEFAULT_CURRENCY,
  SUPPORTED_CURRENCIES,
  type SupportedCurrency,
} from '@/lib/money';
import { subdomainSchema } from '@/lib/subdomain';
import { checkSubdomainAvailable } from '@/lib/subdomain-availability';
import { passwordSchema } from '@/lib/validations';
import { vendorStorefrontUrl } from '@/lib/platform-host';

/**
 * Public vendor signup.
 *
 * The route that turns this from a product the platform owner installs for
 * people into a platform they join by themselves. Until now a vendor could
 * only exist because a platform admin typed it into a form.
 *
 * Deliberately *not* wrapped in `withVendor`: it creates a vendor rather than
 * acting within one, so it uses the unscoped client — the one case where that
 * is the point rather than a smell.
 */

const signupSchema = z.object({
  restaurantName: z.string().min(1, 'Restaurant name is required').max(100),
  subdomain: subdomainSchema,
  /**
   * What this restaurant sells in.
   *
   * Asked at signup because it is the one money decision that cannot be
   * corrected later without repricing: changing it does not convert anything,
   * it relabels every price already entered. For the same reason it is absent
   * from the vendor's own settings allowlist and only a platform admin can
   * change it afterwards.
   */
  currency: z
    .enum(Object.keys(SUPPORTED_CURRENCIES) as [SupportedCurrency])
    .default(DEFAULT_CURRENCY),
  ownerName: z.string().min(1, 'Your name is required').max(100),
  email: z.email('Invalid email').transform(value => value.toLowerCase()),
  password: passwordSchema,
  businessPhone: z.string().min(1, 'Phone is required').max(40),
});

/** GET — is this address free? Used by the signup form as you type. */
export async function GET(request: NextRequest) {
  const subdomain = (
    new URL(request.url).searchParams.get('subdomain') ?? ''
  ).toLowerCase();

  if (!subdomain) {
    return NextResponse.json(
      { available: false, reason: 'Enter an address' },
      { status: 400 }
    );
  }

  return NextResponse.json(await checkSubdomainAvailable(subdomain));
}

export async function POST(request: NextRequest) {
  try {
    // Signup creates a database row and sends mail from an unauthenticated
    // request, so it is throttled harder than an ordinary write.
    const validation = await SecurityMiddleware.validateRequest(request, {
      rateLimit: { maxRequests: 5, windowMs: 60 * 60 * 1000 },
    });

    if (!validation.valid) {
      return SecurityHeaders.applyHeaders(
        NextResponse.json(
          { error: validation.error },
          { status: validation.error === 'Rate limit exceeded' ? 429 : 400 }
        )
      );
    }

    const input = signupSchema.parse(await request.json());

    // Checked here for a good error message; the unique index below is what
    // actually decides, because two signups can race past this point.
    const availability = await checkSubdomainAvailable(input.subdomain);
    if (!availability.available) {
      return NextResponse.json(
        {
          error: availability.reason,
          field: 'subdomain',
        },
        { status: 409 }
      );
    }

    // The vendor and its owner are one unit: a vendor with no owner cannot be
    // signed into, and an owner with no vendor has nowhere to be. Either both
    // land or neither does.
    const created = await db
      .$transaction(async tx => {
        const vendor = await tx.vendor.create({
          data: {
            name: input.restaurantName,
            subdomain: input.subdomain,
            businessEmail: input.email,
            businessPhone: input.businessPhone,
            currency: input.currency,
            // Nothing about this store is public until the owner confirms
            // their address and puts something on the menu.
            status: 'PENDING_VERIFICATION',
            onboardingStep: 'branding',
            settings: '{}',
          },
        });

        const owner = await tx.user.create({
          data: {
            email: input.email,
            name: input.ownerName,
            passwordHash: await bcrypt.hash(input.password, BCRYPT_COST),
            role: 'VENDOR_OWNER',
            isVerified: true,
            vendorId: vendor.id,
          },
        });

        await tx.vendor.update({
          where: { id: vendor.id },
          data: { ownerId: owner.id },
        });

        return { vendor, owner };
      })
      .catch((error: unknown) => {
        // The race the availability check above cannot close.
        if (
          error &&
          typeof error === 'object' &&
          'code' in error &&
          error.code === 'P2002'
        ) {
          return null;
        }
        throw error;
      });

    if (!created) {
      return NextResponse.json(
        { error: 'That address was just taken', field: 'subdomain' },
        { status: 409 }
      );
    }

    const { vendor, owner } = created;

    // The link must point at the NEW vendor's own host, not at whichever host
    // the signup form was served from.
    //
    // `/auth/verify-email` signs the owner in by setting `auth-token`, and the
    // token it mints is bound to their vendor. Opened anywhere else — the
    // platform's marketing site, or the flagship restaurant on the apex — the
    // cookie lands on a host where `getAuthUser` refuses it, because auth is
    // vendor-bound. The owner would be "signed in" and then bounced straight
    // back to a login page.
    const { sent, expiresAt } = await issueEmailVerification({
      user: owner,
      baseUrl: vendorStorefrontUrl(vendor),
      vendorName: vendor.name,
    });

    await recordAudit({
      action: AuditAction.VendorSignedUp,
      actor: { id: owner.id, email: owner.email, role: owner.role },
      request,
      vendor: { id: vendor.id, subdomain: vendor.subdomain },
      target: { type: 'Vendor', id: vendor.id, label: vendor.name },
      after: {
        subdomain: vendor.subdomain,
        currency: vendor.currency,
        status: vendor.status,
        ownerId: owner.id,
        verificationEmailDelivered: sent,
      },
    });

    logger.info('vendor.signed_up', {
      vendorId: vendor.id,
      ownerId: owner.id,
    });

    return SecurityHeaders.applyHeaders(
      NextResponse.json(
        {
          success: true,
          data: {
            vendorId: vendor.id,
            subdomain: vendor.subdomain,
            email: owner.email,
            verificationEmailSent: sent,
            verificationExpiresAt: expiresAt,
          },
          // Said plainly rather than assumed: without the mail there is no way
          // forward, and the person needs to know to use "resend".
          message: sent
            ? 'Check your email to confirm your address.'
            : 'Account created, but the confirmation email could not be sent. Try resending it.',
        },
        { status: 201 }
      )
    );
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        {
          error: 'Validation failed',
          details: error.issues.map(issue => ({
            field: issue.path.join('.'),
            message: issue.message,
          })),
        },
        { status: 400 }
      );
    }

    console.error('Vendor signup error:', error);
    return NextResponse.json(
      { error: 'Could not sign you up' },
      { status: 500 }
    );
  }
}
