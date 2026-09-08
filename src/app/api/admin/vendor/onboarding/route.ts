import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { AuditAction, recordAudit } from '@/lib/audit';
import { withVendor } from '@/lib/request-context';
import { onboardingProgress, publishIfReady } from '@/lib/vendor-publishing';

/**
 * The setup wizard's state.
 *
 * The wizard itself is a checklist over work the admin can already do —
 * branding lives on the settings page, the menu on the menu page — rather than
 * a parallel set of forms. Duplicating those would mean two places to fix
 * every time a field changes, and the vendor would be filling in a wizard copy
 * of a form they will use for real ten minutes later.
 *
 * What is persisted is only the position, so closing the tab does not restart
 * anything, and the *real* progress is derived from the data: an owner who
 * skipped the wizard and added a menu item directly is just as finished.
 */

const STEPS = ['branding', 'hours', 'menu'] as const;

const patchSchema = z.object({
  step: z.enum(STEPS).optional(),
  /** Leave the wizard. Does not publish — the gates still apply. */
  skip: z.boolean().optional(),
});

export const GET = withVendor(
  { capability: 'settings:write' },
  async (_request: NextRequest, { db, vendor }) => {
    const [record, progress] = await Promise.all([
      db.vendor.findFirst({
        where: { id: vendor.id },
        select: {
          onboardingStep: true,
          status: true,
          trialEndsAt: true,
          publishedAt: true,
          logo: true,
          description: true,
          settings: true,
        },
      }),
      onboardingProgress(vendor.id),
    ]);

    if (!record) {
      return NextResponse.json({ error: 'Vendor not found' }, { status: 404 });
    }

    let hours: unknown[] = [];
    try {
      hours =
        (JSON.parse(record.settings) as { openingHours?: unknown[] })
          .openingHours ?? [];
    } catch {
      hours = [];
    }

    return NextResponse.json({
      success: true,
      data: {
        step: record.onboardingStep,
        steps: STEPS,
        status: record.status,
        trialEndsAt: record.trialEndsAt,
        // Each of these is checked from real data rather than a flag the
        // wizard set, so the checklist cannot claim something is done when it
        // was undone afterwards.
        checklist: {
          emailVerified: progress.emailVerified,
          branding: !!record.logo || !!record.description,
          hours: hours.length > 0,
          menu: progress.hasMenuItem,
        },
        published: progress.published,
      },
    });
  }
);

export const PATCH = withVendor(
  { capability: 'settings:write' },
  async (request: NextRequest, { db, vendor, actor }) => {
    try {
      const { step, skip } = patchSchema.parse(await request.json());

      if (!step && skip === undefined) {
        return NextResponse.json(
          { error: 'Nothing to change' },
          { status: 400 }
        );
      }

      const onboardingStep = skip ? null : (step ?? null);

      await db.vendor.update({
        where: { id: vendor.id },
        data: { onboardingStep },
      });

      await recordAudit({
        action: AuditAction.VendorOnboardingStep,
        actor,
        request,
        vendor: { id: vendor.id, subdomain: vendor.subdomain },
        target: { type: 'Vendor', id: vendor.id, label: vendor.name },
        after: { onboardingStep, skipped: !!skip },
      });

      // Skipping the wizard is not skipping the gates — but someone who has
      // quietly satisfied them already should go live rather than wait.
      const published = await publishIfReady(vendor.id, { actor, request });

      return NextResponse.json({
        success: true,
        data: { step: onboardingStep, published },
      });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return NextResponse.json(
          { error: 'Validation failed', details: error.issues },
          { status: 400 }
        );
      }

      console.error('Onboarding update error:', error);
      return NextResponse.json(
        { error: 'Could not save your progress' },
        { status: 500 }
      );
    }
  }
);
