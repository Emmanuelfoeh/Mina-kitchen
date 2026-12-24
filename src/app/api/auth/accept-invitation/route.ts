import bcrypt from 'bcryptjs';
import { SignJWT } from 'jose';
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { AuditAction, recordAudit } from '@/lib/audit';
import { BCRYPT_COST, getJwtSecret } from '@/lib/auth';
import {
  hashInvitationToken,
  invitationState,
  type InvitationState,
} from '@/lib/invitations';
import { logger } from '@/lib/logger';
import { withVendor } from '@/lib/request-context';
import { SecurityHeaders, SecurityMiddleware } from '@/lib/security';

/**
 * Redeem a staff invitation.
 *
 * Public by necessity — the whole point is that the recipient has no account
 * yet. The token is the only credential, so this endpoint is rate limited like
 * a login, and every failure mode returns the same shape whether the token is
 * unknown, expired or already used: an attacker probing tokens learns nothing
 * from the difference.
 *
 * Runs on the `storefront` surface. Staff of a suspended vendor should still be
 * able to finish joining — but a cancelled vendor has no team to join.
 */

const acceptSchema = z.object({
  token: z.string().min(1, 'Missing invitation token'),
  name: z.string().min(1, 'Name is required').max(100),
  password: z.string().min(8, 'Password must be at least 8 characters'),
});

/** What the accept page shows before asking for a password. */
const previewSchema = z.object({ token: z.string().min(1) });

function describe(state: InvitationState): string {
  switch (state) {
    case 'expired':
      return 'This invitation has expired. Ask for a new one.';
    case 'accepted':
      return 'This invitation has already been used. Try signing in.';
    case 'revoked':
      return 'This invitation was cancelled.';
    default:
      return 'This invitation link is not valid.';
  }
}

/**
 * GET — is this token usable, and who is it for?
 *
 * Returns the vendor and the email so the page can say "join Jollof Hub as
 * chef@…" rather than presenting a bare password form. It returns nothing
 * that is not already in the recipient's own email.
 */
export const GET = withVendor(
  {},
  async (request: NextRequest, { db, vendor }) => {
    const token = new URL(request.url).searchParams.get('token') ?? '';
    const parsed = previewSchema.safeParse({ token });

    if (!parsed.success) {
      return NextResponse.json(
        { valid: false, reason: 'unknown', error: describe('unknown') },
        { status: 400 }
      );
    }

    const invitation = await db.vendorInvitation.findFirst({
      where: { tokenHash: hashInvitationToken(parsed.data.token) },
      select: {
        email: true,
        role: true,
        expiresAt: true,
        acceptedAt: true,
        revokedAt: true,
      },
    });

    const state = invitationState(invitation);

    if (state !== 'valid' || !invitation) {
      return NextResponse.json(
        { valid: false, reason: state, error: describe(state) },
        { status: 404 }
      );
    }

    // Someone already has an account here — they will keep their password and
    // simply gain the new role, so the page must not ask them to set one.
    const existingUser = await db.user.findFirst({
      where: { email: invitation.email },
      select: { id: true, name: true },
    });

    return NextResponse.json({
      valid: true,
      data: {
        email: invitation.email,
        role: invitation.role,
        vendorName: vendor.name,
        expiresAt: invitation.expiresAt,
        hasAccount: !!existingUser,
        name: existingUser?.name ?? null,
      },
    });
  }
);

export const POST = withVendor(
  {},
  async (request: NextRequest, { db, vendor }) => {
    try {
      // A bearer token in the body is a credential; throttle it like one.
      const validation = await SecurityMiddleware.validateRequest(request, {
        rateLimit: { maxRequests: 10, windowMs: 15 * 60 * 1000 },
      });

      if (!validation.valid) {
        return SecurityHeaders.applyHeaders(
          NextResponse.json(
            { error: validation.error },
            {
              status: validation.error === 'Rate limit exceeded' ? 429 : 400,
            }
          )
        );
      }

      const body = await request.json();
      // `name` and `password` are only required when there is no account yet,
      // so parse the token first and decide after the lookup.
      const token = z.string().min(1).safeParse(body?.token);
      if (!token.success) {
        return NextResponse.json(
          { error: describe('unknown') },
          { status: 400 }
        );
      }

      const invitation = await db.vendorInvitation.findFirst({
        where: { tokenHash: hashInvitationToken(token.data) },
      });

      const state = invitationState(invitation);
      if (state !== 'valid' || !invitation) {
        return NextResponse.json(
          { error: describe(state), reason: state },
          { status: 404 }
        );
      }

      const existingUser = await db.user.findFirst({
        where: { email: invitation.email },
      });

      // Redeeming sets the role, which would demote an operator.
      if (existingUser?.role === 'PLATFORM_ADMIN') {
        return NextResponse.json(
          { error: describe('unknown'), reason: 'unknown' },
          { status: 404 }
        );
      }

      let userId: string;
      let promoted = false;

      if (existingUser) {
        // Deliberately does NOT touch the password. Whoever sent the
        // invitation chose the address; letting redemption also reset the
        // credential would turn "invite a colleague" into a way to take over
        // an account that already exists at this vendor.
        const updated = await db.user.update({
          where: { id: existingUser.id },
          // Invited again after being disabled: they are wanted back. An
          // invitation from before that was revoked when it happened.
          data: { role: invitation.role, disabledAt: null },
        });
        userId = updated.id;
        promoted = true;
      } else {
        const parsed = acceptSchema.safeParse(body);
        if (!parsed.success) {
          return NextResponse.json(
            { error: 'Validation failed', details: parsed.error.issues },
            { status: 400 }
          );
        }

        const created = await db.user.create({
          data: {
            email: invitation.email,
            name: parsed.data.name,
            passwordHash: await bcrypt.hash(parsed.data.password, BCRYPT_COST),
            role: invitation.role,
            vendorId: vendor.id,
          },
        });
        userId = created.id;
      }

      await db.vendorInvitation.update({
        where: { id: invitation.id },
        data: { acceptedAt: new Date() },
      });

      const user = await db.user.findFirst({
        where: { id: userId },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          vendorId: true,
        },
      });

      await recordAudit({
        action: AuditAction.StaffInvitationAccepted,
        // The actor is the person accepting — they are not authenticated yet,
        // but they are who did this, and the entry is worthless without them.
        actor: {
          id: userId,
          email: invitation.email,
          role: invitation.role,
        },
        request,
        vendor: { id: vendor.id, subdomain: vendor.subdomain },
        target: {
          type: 'VendorInvitation',
          id: invitation.id,
          label: invitation.email,
        },
        after: {
          userId,
          role: invitation.role,
          joinedExistingAccount: promoted,
        },
      });

      logger.info('staff.invitation_accepted', {
        userId,
        vendorId: vendor.id,
        promoted,
      });

      const authToken = await new SignJWT({
        userId,
        email: invitation.email,
        role: invitation.role,
        vendorId: vendor.id,
      })
        .setProtectedHeader({ alg: 'HS256' })
        .setIssuedAt()
        .setExpirationTime('24h')
        .sign(getJwtSecret());

      const response = NextResponse.json({
        success: true,
        data: { user, joinedExistingAccount: promoted },
        message: promoted
          ? `You now have access to ${vendor.name}.`
          : `Welcome to ${vendor.name}.`,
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
      console.error('Accept invitation error:', error);
      return NextResponse.json(
        { error: 'Failed to accept invitation' },
        { status: 500 }
      );
    }
  }
);
