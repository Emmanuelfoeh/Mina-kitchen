import { SignJWT } from 'jose';
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { AuditAction, recordAudit } from '@/lib/audit';
import { getJwtSecret } from '@/lib/auth';
import { db } from '@/lib/db';
import {
  hashVerificationToken,
  verificationState,
  type VerificationState,
} from '@/lib/email-verification';
import { logger } from '@/lib/logger';
import { SecurityHeaders, SecurityMiddleware } from '@/lib/security';
import { assertTransition, trialEndsAt } from '@/lib/vendor-status';
import { publishIfReady } from '@/lib/vendor-publishing';

/**
 * Confirm an email address.
 *
 * For a vendor owner this is the gate on the whole account: signup leaves the
 * vendor in PENDING_VERIFICATION, and following this link is what starts the
 * trial. For a diner it simply marks the address confirmed — settling the
 * standing debt where `/api/auth/register` promised a verification email and
 * sent nothing.
 *
 * Unauthenticated by necessity: the point is to reach someone who cannot yet
 * sign in. The token is the only credential, so it is rate limited, and every
 * failure returns the same shape whether it is unknown, expired or already
 * used.
 */

const redeemSchema = z.object({ token: z.string().min(1) });

function describe(state: VerificationState): string {
  switch (state) {
    case 'expired':
      return 'This confirmation link has expired. Request a new one.';
    case 'consumed':
      return 'This address is already confirmed. Try signing in.';
    default:
      return 'This confirmation link is not valid.';
  }
}

/** GET — is this link usable? Lets the page say so before doing anything. */
export async function GET(request: NextRequest) {
  const token = new URL(request.url).searchParams.get('token') ?? '';
  const parsed = redeemSchema.safeParse({ token });

  if (!parsed.success) {
    return NextResponse.json(
      { valid: false, reason: 'unknown', error: describe('unknown') },
      { status: 400 }
    );
  }

  const row = await db.emailVerificationToken.findUnique({
    where: { tokenHash: hashVerificationToken(parsed.data.token) },
    select: {
      email: true,
      expiresAt: true,
      consumedAt: true,
      user: { select: { name: true, vendor: { select: { name: true } } } },
    },
  });

  const state = verificationState(row);
  if (state !== 'valid' || !row) {
    return NextResponse.json(
      { valid: false, reason: state, error: describe(state) },
      { status: 404 }
    );
  }

  return NextResponse.json({
    valid: true,
    data: {
      email: row.email,
      name: row.user.name,
      vendorName: row.user.vendor.name,
      expiresAt: row.expiresAt,
    },
  });
}

export async function POST(request: NextRequest) {
  try {
    const validation = await SecurityMiddleware.validateRequest(request, {
      rateLimit: { maxRequests: 10, windowMs: 15 * 60 * 1000 },
    });

    if (!validation.valid) {
      return SecurityHeaders.applyHeaders(
        NextResponse.json(
          { error: validation.error },
          { status: validation.error === 'Rate limit exceeded' ? 429 : 400 }
        )
      );
    }

    const parsed = redeemSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: describe('unknown') }, { status: 400 });
    }

    const row = await db.emailVerificationToken.findUnique({
      where: { tokenHash: hashVerificationToken(parsed.data.token) },
      include: { user: { include: { vendor: true } } },
    });

    const state = verificationState(row);
    if (state !== 'valid' || !row) {
      return NextResponse.json(
        { error: describe(state), reason: state },
        { status: 404 }
      );
    }

    const { user } = row;

    // The token was issued for a specific address. Someone who changed their
    // email after requesting it must not be able to complete the old one and
    // end up with a "verified" address they no longer use.
    if (row.email !== user.email) {
      return NextResponse.json(
        {
          error:
            'This link was sent to a different address than the one on the account.',
          reason: 'email_changed',
        },
        { status: 409 }
      );
    }

    const now = new Date();

    await db.$transaction(async tx => {
      await tx.emailVerificationToken.update({
        where: { id: row.id },
        data: { consumedAt: now },
      });

      await tx.user.update({
        where: { id: user.id },
        data: { emailVerifiedAt: now },
      });
    });

    // Confirming the owner's address is what starts the vendor's life. A
    // diner's confirmation changes nothing about the store.
    const vendor = user.vendor;
    const startsTrial =
      vendor.status === 'PENDING_VERIFICATION' && vendor.ownerId === user.id;

    if (startsTrial) {
      assertTransition(vendor.status, 'TRIALING');
      await db.vendor.update({
        where: { id: vendor.id },
        data: { status: 'TRIALING', trialEndsAt: trialEndsAt(now) },
      });
    }

    const actor = { id: user.id, email: user.email, role: user.role };

    await recordAudit({
      action: AuditAction.VendorEmailVerified,
      actor,
      request,
      vendor: { id: vendor.id, subdomain: vendor.subdomain },
      target: { type: 'User', id: user.id, label: user.email },
      before: startsTrial ? { status: vendor.status } : undefined,
      after: startsTrial
        ? { status: 'TRIALING', emailVerifiedAt: now }
        : { emailVerifiedAt: now },
    });

    // Verification may be the second of the two conditions for going live —
    // a vendor that added a menu item before confirming is ready the moment
    // they click this.
    const published = await publishIfReady(vendor.id, { actor, request });

    logger.info('auth.email_verified', {
      userId: user.id,
      vendorId: vendor.id,
      startedTrial: startsTrial,
      published,
    });

    // Signed in on the spot: they have just proved the address, and sending
    // them to a login form to retype a password they set minutes ago is a step
    // that only loses people.
    const authToken = await new SignJWT({
      userId: user.id,
      email: user.email,
      role: user.role,
      vendorId: vendor.id,
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt()
      .setExpirationTime('24h')
      .sign(getJwtSecret());

    const response = NextResponse.json({
      success: true,
      data: {
        role: user.role,
        startedTrial: startsTrial,
        published,
        // Where the client should go next.
        next: user.role === 'CUSTOMER' ? '/' : '/admin/onboarding',
      },
      message: startsTrial
        ? `Email confirmed. Your trial has started.`
        : 'Email confirmed.',
    });

    response.cookies.set('auth-token', authToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 24 * 60 * 60,
      path: '/',
    });

    return SecurityHeaders.applyHeaders(response);
  } catch (error) {
    console.error('Verify email error:', error);
    return NextResponse.json(
      { error: 'Could not confirm your email' },
      { status: 500 }
    );
  }
}
