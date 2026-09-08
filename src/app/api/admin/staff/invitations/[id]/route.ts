import { NextResponse, type NextRequest } from 'next/server';

import { AuditAction, recordAudit } from '@/lib/audit';
import { withVendor } from '@/lib/request-context';

/**
 * DELETE — revoke an outstanding invitation.
 *
 * Marked revoked rather than deleted. The row is the only record that someone
 * was invited at all, and "who invited a stranger, and who cancelled it" is
 * exactly the question an audit exists to answer. The token stops working
 * either way.
 */
export const DELETE = withVendor<{ params: Promise<{ id: string }> }>(
  { capability: 'staff:manage' },
  async (request: NextRequest, { db, vendor, actor }, context) => {
    const { id } = await context.params;

    // Scoped client: an id from another vendor simply does not resolve.
    const invitation = await db.vendorInvitation.findFirst({ where: { id } });

    if (!invitation) {
      return NextResponse.json(
        { error: 'Invitation not found' },
        { status: 404 }
      );
    }

    if (invitation.acceptedAt) {
      return NextResponse.json(
        {
          error: 'That invitation has already been accepted',
          hint: 'Remove their access from the customers list instead.',
        },
        { status: 409 }
      );
    }

    if (invitation.revokedAt) {
      // Already revoked is the state the caller wanted, so this is not a
      // failure — just nothing left to do.
      return NextResponse.json({ success: true, message: 'Already revoked' });
    }

    await db.vendorInvitation.update({
      where: { id },
      data: { revokedAt: new Date() },
    });

    await recordAudit({
      action: AuditAction.StaffInvitationRevoked,
      actor,
      request,
      vendor: { id: vendor.id, subdomain: vendor.subdomain },
      target: {
        type: 'VendorInvitation',
        id: invitation.id,
        label: invitation.email,
      },
      before: { email: invitation.email, role: invitation.role },
      after: { revoked: true },
    });

    return NextResponse.json({ success: true, message: 'Invitation revoked' });
  }
);
