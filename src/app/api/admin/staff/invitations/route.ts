import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { AuditAction, recordAudit } from '@/lib/audit';
import {
  generateInvitationToken,
  invitationUrl,
  INVITATION_TTL_DAYS,
} from '@/lib/invitations';
import { NotificationService } from '@/lib/notifications';
import { assertWithinPlan, PlanLimitError } from '@/lib/plan-limits';
import { withVendor } from '@/lib/request-context';
import { getRequestBaseUrl } from '@/lib/vendor-metadata';

/**
 * Staff invitations.
 *
 * Adding a colleague used to mean creating their account and choosing their
 * password — so the vendor knew it, and the new person never proved they owned
 * the address. An invitation reverses both: the vendor names an address and a
 * role, and the person themselves sets the password when they accept.
 */

const ROLE_LABELS: Record<string, string> = {
  VENDOR_STAFF: 'Staff',
  VENDOR_OWNER: 'Owner',
};

const inviteSchema = z.object({
  email: z
    .string()
    .email('Invalid email')
    .transform(v => v.toLowerCase()),
  // Not `UserRole`: a vendor may not mint a platform admin, and "invite
  // someone as a customer" is not a thing — diners sign themselves up.
  role: z.enum(['VENDOR_STAFF', 'VENDOR_OWNER']),
});

/** GET — the invitations this vendor has outstanding. */
export const GET = withVendor(
  { capability: 'staff:manage' },
  async (_request: NextRequest, { db }) => {
    const invitations = await db.vendorInvitation.findMany({
      where: { acceptedAt: null, revokedAt: null },
      orderBy: { createdAt: 'desc' },
      // tokenHash is deliberately not selected. Nothing outside the accept
      // handler has any use for it.
      select: {
        id: true,
        email: true,
        role: true,
        expiresAt: true,
        createdAt: true,
        invitedById: true,
      },
    });

    return NextResponse.json({
      success: true,
      data: {
        invitations: invitations.map(invitation => ({
          ...invitation,
          expired: invitation.expiresAt < new Date(),
        })),
      },
    });
  }
);

/** POST — invite someone, or re-issue an invitation already sent to them. */
export const POST = withVendor(
  { capability: 'staff:manage' },
  async (request: NextRequest, { db, vendor, user, actor }) => {
    try {
      const { email, role } = inviteSchema.parse(await request.json());

      // Someone who already works here does not need an invitation, and
      // issuing one would produce a token that changes their role on redemption
      // — a quieter way to grant privilege than changing it outright.
      const existingUser = await db.user.findFirst({
        where: { email },
        select: { id: true, role: true },
      });

      if (existingUser && existingUser.role !== 'CUSTOMER') {
        return NextResponse.json(
          {
            error: 'That person is already on your team',
            hint: 'Change their role from the customers list instead.',
          },
          { status: 409 }
        );
      }

      // Only a *new* invitation consumes a seat. Re-sending one to someone
      // already invited replaces their row, so charging for it would make a
      // vendor at their limit unable to resend a link that got lost — the
      // moment they most need to.
      const alreadyInvited = await db.vendorInvitation.findUnique({
        where: { vendorId_email: { vendorId: vendor.id, email } },
        select: { id: true, acceptedAt: true, revokedAt: true },
      });
      const isNewSeat =
        !alreadyInvited ||
        !!alreadyInvited.acceptedAt ||
        !!alreadyInvited.revokedAt;

      if (isNewSeat) {
        // An outstanding invitation counts towards the limit: it becomes a
        // staff member without anyone checking again.
        await assertWithinPlan(vendor, 'staff');
      }

      const { token, tokenHash, expiresAt } = generateInvitationToken();

      // Re-inviting replaces the row rather than adding a second live token:
      // an address should never have two working invitations, because revoking
      // one would leave the other usable.
      const invitation = await db.vendorInvitation.upsert({
        where: { vendorId_email: { vendorId: vendor.id, email } },
        create: {
          email,
          role,
          tokenHash,
          expiresAt,
          invitedById: user.id,
          vendorId: vendor.id,
        },
        update: {
          role,
          tokenHash,
          expiresAt,
          invitedById: user.id,
          acceptedAt: null,
          revokedAt: null,
        },
      });

      const baseUrl = await getRequestBaseUrl();
      const sent = await NotificationService.sendStaffInvitation({
        to: email,
        vendorName: vendor.name,
        inviterName: user.name,
        roleLabel: ROLE_LABELS[role] ?? role,
        acceptUrl: invitationUrl(baseUrl, token),
        expiresAt,
      });

      await recordAudit({
        action: AuditAction.StaffInvited,
        actor,
        request,
        vendor: { id: vendor.id, subdomain: vendor.subdomain },
        target: { type: 'VendorInvitation', id: invitation.id, label: email },
        after: { email, role, expiresAt, emailDelivered: sent },
      });

      if (!sent) {
        // The token exists only in that email. Saying "invited" when the mail
        // bounced leaves the vendor waiting on someone who was never told.
        return NextResponse.json(
          {
            error: 'Invitation saved, but the email could not be sent',
            hint: 'Check the address and use Resend again.',
            data: { id: invitation.id, email, role },
          },
          { status: 502 }
        );
      }

      return NextResponse.json({
        success: true,
        data: {
          id: invitation.id,
          email,
          role,
          expiresAt,
        },
        message: `Invitation sent. It expires in ${INVITATION_TTL_DAYS} days.`,
      });
    } catch (error) {
      // A plan limit is an expected outcome, not an unexpected failure —
      // `withVendor` turns it into a 402 that names the limit. The catch-all
      // below is for things that genuinely went wrong.
      if (error instanceof PlanLimitError) throw error;

      if (error instanceof z.ZodError) {
        return NextResponse.json(
          { error: 'Validation failed', details: error.issues },
          { status: 400 }
        );
      }

      console.error('Create staff invitation error:', error);
      return NextResponse.json(
        { error: 'Failed to send invitation' },
        { status: 500 }
      );
    }
  }
);
