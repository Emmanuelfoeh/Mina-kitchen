import { NextResponse, type NextRequest } from 'next/server';

import { AuditAction, recordAudit } from '@/lib/audit';
import { requirePlatformAdmin } from '@/lib/auth';
import { db } from '@/lib/db';
import { checkDomainOwnership } from '@/lib/domains';

/**
 * Switch a verified domain on, or turn one off.
 *
 * This is the only place `Vendor.customDomain` is ever set, and it re-checks
 * DNS immediately before doing it. Trusting a `verifiedAt` from last week
 * would let someone verify a domain, let it lapse, and keep routing after it
 * had been transferred to somebody else.
 */
export const POST = requirePlatformAdmin(
  async (
    request: NextRequest,
    actor,
    context?: { params: Promise<{ id: string }> }
  ) => {
    const { id } = (await context?.params) ?? { id: '' };

    const row = await db.domainVerification.findUnique({
      where: { id },
      include: {
        vendor: { select: { id: true, name: true, subdomain: true } },
      },
    });

    if (!row) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    if (row.status === 'PENDING' || row.status === 'FAILED') {
      return NextResponse.json(
        { error: 'That domain has not been verified yet.' },
        { status: 409 }
      );
    }

    const recheck = await checkDomainOwnership(row.domain, row.txtToken);
    if (!recheck.verified) {
      await db.domainVerification.update({
        where: { id },
        data: { status: 'FAILED', lastError: recheck.reason },
      });
      return NextResponse.json(
        {
          error: `The TXT record is no longer there: ${recheck.reason}`,
          reason: 'reverification_failed',
        },
        { status: 409 }
      );
    }

    const activatedAt = new Date();

    await db.$transaction(async tx => {
      await tx.domainVerification.update({
        where: { id },
        data: { status: 'ACTIVE', activatedAt, lastError: null },
      });
      // The moment routing begins.
      await tx.vendor.update({
        where: { id: row.vendorId },
        data: { customDomain: row.domain },
      });
    });

    await recordAudit({
      action: AuditAction.DomainActivated,
      actor,
      request,
      vendor: { id: row.vendorId, subdomain: row.vendor.subdomain },
      target: { type: 'DomainVerification', id: row.id, label: row.domain },
      after: { domain: row.domain, status: 'ACTIVE', activatedAt },
    });

    return NextResponse.json({ success: true, data: { activatedAt } });
  }
);

/** DELETE — stop serving a domain without deleting the vendor's claim. */
export const DELETE = requirePlatformAdmin(
  async (
    request: NextRequest,
    actor,
    context?: { params: Promise<{ id: string }> }
  ) => {
    const { id } = (await context?.params) ?? { id: '' };

    const row = await db.domainVerification.findUnique({
      where: { id },
      include: { vendor: { select: { subdomain: true } } },
    });

    if (!row) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    await db.$transaction(async tx => {
      await tx.domainVerification.update({
        where: { id },
        data: { status: 'VERIFIED', activatedAt: null },
      });
      await tx.vendor.updateMany({
        where: { id: row.vendorId, customDomain: row.domain },
        data: { customDomain: null },
      });
    });

    await recordAudit({
      action: AuditAction.DomainRemoved,
      actor,
      request,
      vendor: { id: row.vendorId, subdomain: row.vendor.subdomain },
      target: { type: 'DomainVerification', id: row.id, label: row.domain },
      before: { status: 'ACTIVE' },
      after: { status: 'VERIFIED', deactivatedByPlatform: true },
    });

    return NextResponse.json({ success: true });
  }
);
