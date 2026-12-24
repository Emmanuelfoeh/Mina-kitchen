import { AuditAction, recordAudit, type AuditActor } from '@/lib/audit';
import { db } from '@/lib/db';
import { logger } from '@/lib/logger';
import { orderableDishes } from '@/lib/menu-status';

/**
 * When a storefront becomes publicly reachable.
 *
 * The decision itself lives in `vendor-access.ts` and is a null check on
 * `publishedAt`, which keeps it pure and free. This is the other half: the one
 * place that decides when to *set* it.
 *
 * Two conditions, both from the agreed onboarding rule — the storefront stays
 * hidden until the owner's email is verified and there is at least one thing
 * to sell:
 *
 *  1. The vendor is past PENDING_VERIFICATION.
 *  2. At least one active menu item exists.
 *
 * It runs after verification and after a menu item is created, because either
 * can be the event that completes the pair, and neither knows about the other.
 * Publishing is one-way: taking the last item off the menu closes the kitchen,
 * not the account, and a store that has been live should not silently vanish
 * because someone was tidying up.
 */
export async function publishIfReady(
  vendorId: string,
  context?: { actor?: AuditActor | null; request?: Request | null }
): Promise<boolean> {
  const vendor = await db.vendor.findUnique({
    where: { id: vendorId },
    select: {
      id: true,
      name: true,
      subdomain: true,
      status: true,
      publishedAt: true,
    },
  });

  if (!vendor) return false;
  if (vendor.publishedAt) return false;
  if (vendor.status === 'PENDING_VERIFICATION') return false;
  if (vendor.status === 'CANCELLED') return false;

  const sellable = await db.menuItem.count({
    where: { vendorId, ...orderableDishes() },
  });
  if (sellable === 0) return false;

  const publishedAt = new Date();

  // Conditional on `publishedAt` still being null so two concurrent requests
  // — verification finishing while the first menu item is saved — cannot both
  // publish and write two audit entries for one event.
  const claimed = await db.vendor.updateMany({
    where: { id: vendorId, publishedAt: null },
    data: { publishedAt, onboardingStep: null },
  });

  if (claimed.count === 0) return false;

  await recordAudit({
    action: AuditAction.VendorPublished,
    actor: context?.actor ?? null,
    request: context?.request ?? null,
    vendor: { id: vendor.id, subdomain: vendor.subdomain },
    target: { type: 'Vendor', id: vendor.id, label: vendor.name },
    after: { publishedAt, menuItems: sellable },
  });

  logger.info('vendor.published', { vendorId, menuItems: sellable });

  return true;
}

/** What still stands between this vendor and a live storefront. */
export async function onboardingProgress(vendorId: string): Promise<{
  emailVerified: boolean;
  hasMenuItem: boolean;
  published: boolean;
}> {
  const [vendor, sellable] = await Promise.all([
    db.vendor.findUnique({
      where: { id: vendorId },
      select: { status: true, publishedAt: true },
    }),
    db.menuItem.count({ where: { vendorId, ...orderableDishes() } }),
  ]);

  return {
    emailVerified: !!vendor && vendor.status !== 'PENDING_VERIFICATION',
    hasMenuItem: sellable > 0,
    published: !!vendor?.publishedAt,
  };
}
