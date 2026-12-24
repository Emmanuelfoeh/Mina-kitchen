import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { AuditAction, recordAudit } from '@/lib/audit';
import { requirePlatformAdmin } from '@/lib/auth';
import { db } from '@/lib/db';
import {
  HANDOFF_SECONDS,
  IMPERSONATION_COOKIE,
  IMPERSONATION_MINUTES,
  impersonationCookieOptions,
  issueHandoffToken,
  readImpersonationToken,
} from '@/lib/impersonation';
import { vendorStorefrontUrl } from '@/lib/platform-host';
import { logger } from '@/lib/logger';

/**
 * Start and stop a support session.
 *
 * Start is a `POST` with an explicit `write` flag; there is no way to acquire
 * write access by accident. Stop is a `DELETE`, and clears only the
 * impersonation cookie — the admin's own session is untouched, so ending a
 * support session does not mean signing back in.
 */

const startSchema = z.object({
  vendorId: z.string().min(1),
  /** Opt-in, and audited separately from a read-only look. */
  write: z.boolean().default(false),
  /** Why. Recorded, because "who did this and why" is the point of the log. */
  reason: z.string().min(1, 'A reason is required').max(200),
});

export const POST = requirePlatformAdmin(
  async (request: NextRequest, actor) => {
    try {
      const { vendorId, write, reason } = startSchema.parse(
        await request.json()
      );

      const vendor = await db.vendor.findUnique({
        where: { id: vendorId },
        select: {
          id: true,
          name: true,
          subdomain: true,
          customDomain: true,
          ownerId: true,
        },
      });

      if (!vendor) {
        return NextResponse.json(
          { error: 'Vendor not found' },
          { status: 404 }
        );
      }

      // The owner's view is the one worth borrowing — it is the only role that
      // can see everything a support question might be about.
      const subject = vendor.ownerId
        ? await db.user.findFirst({
            where: { id: vendor.ownerId, disabledAt: null },
            select: { id: true, email: true, role: true },
          })
        : await db.user.findFirst({
            where: { vendorId, role: 'VENDOR_OWNER', disabledAt: null },
            select: { id: true, email: true, role: true },
          });

      if (!subject) {
        return NextResponse.json(
          {
            error:
              'That vendor has no active owner account to view as. Nothing to impersonate.',
          },
          { status: 409 }
        );
      }

      // A ticket, not a session. The console cannot set a cookie for the
      // vendor's host, so the operator is sent there with something that is
      // only good for sixty seconds and only good for being exchanged.
      const ticket = await issueHandoffToken({
        actorId: actor.id,
        actorEmail: actor.email,
        vendorId: vendor.id,
        subjectUserId: subject.id,
        subjectEmail: subject.email,
        write,
      });

      const handoffUrl = new URL(
        '/api/impersonate/accept',
        vendorStorefrontUrl(vendor)
      );
      handoffUrl.searchParams.set('token', ticket);

      await recordAudit({
        action: AuditAction.ImpersonationStarted,
        actor: {
          id: actor.id,
          email: actor.email,
          role: actor.role,
          impersonating: true,
          impersonatedUserId: subject.id,
        },
        request,
        vendor: { id: vendor.id, subdomain: vendor.subdomain },
        target: { type: 'User', id: subject.id, label: subject.email },
        after: {
          reason,
          write,
          expiresInMinutes: IMPERSONATION_MINUTES,
        },
      });

      logger.info('impersonation.started', {
        actorId: actor.id,
        vendorId: vendor.id,
        write,
      });

      // No cookie is set here. One set on the console's host would never be
      // sent to the vendor's, so it would only ever be a session nobody could
      // use — and a second, invisible one to have to end.
      return NextResponse.json({
        success: true,
        data: {
          vendor: {
            id: vendor.id,
            name: vendor.name,
            subdomain: vendor.subdomain,
          },
          write,
          expiresInMinutes: IMPERSONATION_MINUTES,
          handoffExpiresInSeconds: HANDOFF_SECONDS,
          url: handoffUrl.toString(),
        },
      });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return NextResponse.json(
          { error: 'Validation failed', details: error.issues },
          { status: 400 }
        );
      }
      console.error('Impersonation start error:', error);
      return NextResponse.json(
        { error: 'Could not start the session' },
        { status: 500 }
      );
    }
  }
);

/**
 * DELETE — end the session.
 *
 * Deliberately not `requirePlatformAdmin`: the caller is holding an
 * impersonation cookie, and on the vendor host `getAuthUser` resolves them as
 * the vendor. Requiring the platform role here would make the only way out of
 * a support session be waiting for it to expire.
 */
export async function DELETE(request: NextRequest) {
  const claims = await readImpersonationToken(
    request.cookies.get(IMPERSONATION_COOKIE)?.value
  );

  const response = NextResponse.json({ success: true });
  response.cookies.set(IMPERSONATION_COOKIE, '', impersonationCookieOptions(0));

  if (claims) {
    await recordAudit({
      action: AuditAction.ImpersonationStopped,
      actor: {
        id: claims.actorId,
        email: claims.actorEmail,
        role: 'PLATFORM_ADMIN',
        impersonating: true,
        impersonatedUserId: claims.subjectUserId,
      },
      request,
      vendor: { id: claims.vendorId },
      target: {
        type: 'User',
        id: claims.subjectUserId,
        label: claims.subjectEmail,
      },
    });

    logger.info('impersonation.stopped', {
      actorId: claims.actorId,
      vendorId: claims.vendorId,
    });
  }

  return response;
}
