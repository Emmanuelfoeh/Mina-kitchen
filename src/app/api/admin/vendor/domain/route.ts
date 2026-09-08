import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { AuditAction, recordAudit } from '@/lib/audit';
import { db } from '@/lib/db';
import {
  checkDomainOwnership,
  generateDomainToken,
  isReservedDomain,
  MAX_VERIFICATION_ATTEMPTS,
  normaliseDomain,
  TXT_RECORD_PREFIX,
  txtRecordName,
} from '@/lib/domains';
import { withVendor } from '@/lib/request-context';

/**
 * A vendor's custom domain.
 *
 * Claiming does not route anything. The domain only reaches
 * `Vendor.customDomain` — which is what middleware resolves — once ownership
 * has been proved and a platform admin has switched it on.
 */

const claimSchema = z.object({ domain: z.string().min(1) });

function present(row: {
  domain: string;
  txtToken: string;
  status: string;
  verifiedAt: Date | null;
  activatedAt: Date | null;
  lastError: string | null;
  checkCount: number;
}) {
  return {
    domain: row.domain,
    status: row.status,
    verifiedAt: row.verifiedAt,
    activatedAt: row.activatedAt,
    lastError: row.lastError,
    attemptsLeft: Math.max(0, MAX_VERIFICATION_ATTEMPTS - row.checkCount),
    // Everything the vendor needs to paste into their DNS panel.
    record: {
      type: 'TXT',
      name: txtRecordName(row.domain),
      host: TXT_RECORD_PREFIX,
      value: row.txtToken,
    },
  };
}

export const GET = withVendor(
  { capability: 'settings:write' },
  async (_request: NextRequest, { db: scoped }) => {
    const row = await scoped.domainVerification.findFirst({
      orderBy: { createdAt: 'desc' },
    });

    return NextResponse.json({
      success: true,
      data: row ? present(row) : null,
    });
  }
);

/** POST — claim a domain, or replace an unfinished claim. */
export const POST = withVendor(
  { capability: 'settings:write' },
  async (request: NextRequest, { vendor, actor }) => {
    try {
      const { domain: raw } = claimSchema.parse(await request.json());

      const domain = normaliseDomain(raw);
      if (!domain) {
        return NextResponse.json(
          { error: 'That does not look like a domain name.', field: 'domain' },
          { status: 400 }
        );
      }

      if (isReservedDomain(domain)) {
        return NextResponse.json(
          { error: 'That domain belongs to the platform.', field: 'domain' },
          { status: 400 }
        );
      }

      // Checked against every vendor, not just this one: two stores cannot
      // both be claiming the same hostname, even before either has proved it.
      const claimedElsewhere = await db.domainVerification.findUnique({
        where: { domain },
        select: { vendorId: true },
      });

      if (claimedElsewhere && claimedElsewhere.vendorId !== vendor.id) {
        // Deliberately does not say who has it.
        return NextResponse.json(
          { error: 'That domain is already claimed.', field: 'domain' },
          { status: 409 }
        );
      }

      // Re-claiming issues a fresh token: proving ownership once should not
      // leave an old proof lying around that still works.
      const txtToken = generateDomainToken();

      const row = await db.domainVerification.upsert({
        where: { domain },
        create: { domain, txtToken, vendorId: vendor.id },
        update: {
          txtToken,
          status: 'PENDING',
          verifiedAt: null,
          activatedAt: null,
          lastError: null,
          checkCount: 0,
        },
      });

      await recordAudit({
        action: AuditAction.DomainClaimed,
        actor,
        request,
        vendor: { id: vendor.id, subdomain: vendor.subdomain },
        target: { type: 'DomainVerification', id: row.id, label: domain },
        after: { domain, status: row.status },
      });

      return NextResponse.json({ success: true, data: present(row) });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return NextResponse.json(
          { error: 'Validation failed', details: error.issues },
          { status: 400 }
        );
      }
      console.error('Domain claim error:', error);
      return NextResponse.json(
        { error: 'Could not claim that domain' },
        { status: 500 }
      );
    }
  }
);

/** PATCH — check DNS now. */
export const PATCH = withVendor(
  { capability: 'settings:write' },
  async (request: NextRequest, { db: scoped, vendor, actor }) => {
    const row = await scoped.domainVerification.findFirst({
      orderBy: { createdAt: 'desc' },
    });

    if (!row) {
      return NextResponse.json(
        { error: 'No domain claimed yet.' },
        { status: 404 }
      );
    }

    if (row.status === 'ACTIVE') {
      return NextResponse.json({ success: true, data: present(row) });
    }

    // A DNS lookup per button press is someone else's resolver being used as
    // a toy. The cap is generous and resets when the domain is re-claimed.
    if (row.checkCount >= MAX_VERIFICATION_ATTEMPTS) {
      return NextResponse.json(
        {
          error:
            'Too many verification attempts. Remove and re-add the domain to start again.',
        },
        { status: 429 }
      );
    }

    const result = await checkDomainOwnership(row.domain, row.txtToken);

    const updated = await db.domainVerification.update({
      where: { id: row.id },
      data: {
        checkCount: { increment: 1 },
        lastCheckedAt: new Date(),
        ...(result.verified
          ? { status: 'VERIFIED', verifiedAt: new Date(), lastError: null }
          : { lastError: result.reason }),
      },
    });

    if (result.verified) {
      await recordAudit({
        action: AuditAction.DomainVerified,
        actor,
        request,
        vendor: { id: vendor.id, subdomain: vendor.subdomain },
        target: {
          type: 'DomainVerification',
          id: row.id,
          label: row.domain,
        },
        after: { domain: row.domain, status: 'VERIFIED' },
      });
    }

    return NextResponse.json({
      success: result.verified,
      data: present(updated),
      message: result.verified
        ? 'Ownership confirmed. The platform will switch it on shortly.'
        : result.reason,
    });
  }
);

/** DELETE — give up the claim, and stop serving it if it was live. */
export const DELETE = withVendor(
  { capability: 'settings:write' },
  async (request: NextRequest, { db: scoped, vendor, actor }) => {
    const row = await scoped.domainVerification.findFirst({
      orderBy: { createdAt: 'desc' },
    });

    if (!row) {
      return NextResponse.json({ success: true, data: null });
    }

    await db.$transaction(async tx => {
      await tx.domainVerification.delete({ where: { id: row.id } });
      // Routing and the claim are removed together: leaving `customDomain`
      // set with no verification behind it is the exact state this feature
      // exists to prevent.
      await tx.vendor.updateMany({
        where: { id: vendor.id, customDomain: row.domain },
        data: { customDomain: null },
      });
    });

    await recordAudit({
      action: AuditAction.DomainRemoved,
      actor,
      request,
      vendor: { id: vendor.id, subdomain: vendor.subdomain },
      target: { type: 'DomainVerification', id: row.id, label: row.domain },
      before: { domain: row.domain, status: row.status },
    });

    return NextResponse.json({ success: true, data: null });
  }
);
