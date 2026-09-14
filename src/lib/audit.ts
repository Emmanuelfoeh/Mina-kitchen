import type { Prisma, UserRole } from '@prisma/client';

import { db } from '@/lib/db';

/**
 * The append-only record of privileged actions.
 *
 * Before this, deleting a vendor cascaded every user, menu item and order it
 * owned and left nothing behind saying who had done it or what had been there.
 * Two route handlers carried a `TODO: Log admin actions` and nothing else.
 *
 * Every privileged write now names its actor here. That is worth having on its
 * own, and it is also the precondition for support impersonation being safe to
 * offer at all — "view as vendor" is only acceptable when every action taken
 * through it is attributable to the real person behind it.
 */

/**
 * Action names, dotted `subject.verb_in_past_tense`.
 *
 * Kept in one place so the log stays queryable: a typo'd string literal at a
 * call site produces an entry that no filter will ever find.
 */
export const AuditAction = {
  VendorCreated: 'vendor.created',
  VendorUpdated: 'vendor.updated',
  VendorStatusChanged: 'vendor.status_changed',
  VendorPlanChanged: 'vendor.plan_changed',
  VendorDeleted: 'vendor.deleted',
  VendorSettingsUpdated: 'vendor.settings_updated',
  VendorSignedUp: 'vendor.signed_up',
  VendorEmailVerified: 'vendor.email_verified',
  VendorPublished: 'vendor.published',
  VendorOnboardingStep: 'vendor.onboarding_step',

  StaffInvited: 'staff.invited',
  StaffInvitationResent: 'staff.invitation_resent',
  StaffInvitationRevoked: 'staff.invitation_revoked',
  StaffInvitationAccepted: 'staff.invitation_accepted',

  /** A bulk read of customer names, emails and phone numbers. */
  CustomersExported: 'user.exported',

  UserCreated: 'user.created',
  UserUpdated: 'user.updated',
  UserRoleChanged: 'user.role_changed',
  UserDeleted: 'user.deleted',
  UserPasswordChanged: 'user.password_changed',

  OrderStatusChanged: 'order.status_changed',
  OrderPaymentStatusChanged: 'order.payment_status_changed',
  OrderBulkStatusChanged: 'order.bulk_status_changed',
  /** A bulk read of customer names, emails and phone numbers. */
  OrdersExported: 'order.exported',

  BillingCheckoutStarted: 'billing.checkout_started',
  BillingSubscriptionCreated: 'billing.subscription_created',
  BillingSubscriptionCancelled: 'billing.subscription_cancelled',
  BillingPaymentSucceeded: 'billing.payment_succeeded',
  BillingPaymentFailed: 'billing.payment_failed',
  BillingTrialExpired: 'billing.trial_expired',
  BillingGraceExpired: 'billing.grace_expired',

  DomainClaimed: 'domain.claimed',
  DomainVerified: 'domain.verified',
  DomainActivated: 'domain.activated',
  DomainRemoved: 'domain.removed',

  ImpersonationStarted: 'impersonation.started',
  ImpersonationStopped: 'impersonation.stopped',
} as const;

export type AuditActionName = (typeof AuditAction)[keyof typeof AuditAction];

export interface AuditActor {
  id?: string | null;
  email?: string | null;
  role?: UserRole | null;
  /**
   * True when a platform admin was acting as the vendor. The actor stays the
   * real person — never the account being impersonated.
   */
  impersonating?: boolean;
  /** Whose view was being borrowed. Only meaningful with `impersonating`. */
  impersonatedUserId?: string | null;
}

export interface AuditTarget {
  type: string;
  id: string;
  /**
   * A human-readable name, captured now. The target is often about to be
   * deleted, and `targetId: "clx…"` alone makes the entry unreadable
   * afterwards.
   */
  label?: string | null;
}

export interface AuditEntryInput {
  action: AuditActionName;
  actor: AuditActor | null;
  target: AuditTarget;
  /** The vendor the action concerned. Null for platform-wide actions. */
  vendor?: { id: string; subdomain?: string | null } | null;
  before?: unknown;
  after?: unknown;
  /** The request, for IP and user-agent. */
  request?: Request | null;
}

/**
 * Field names never written to the log, matched case-insensitively as a
 * substring. An audit trail that quietly accumulates password hashes is a
 * liability, not a control.
 */
const REDACTED_KEYS = [
  'password',
  'passwordhash',
  'token',
  'secret',
  'apikey',
  'authorization',
  'cookie',
];

function isRedacted(key: string): boolean {
  const lower = key.toLowerCase();
  return REDACTED_KEYS.some(needle => lower.includes(needle));
}

/**
 * Make a value safe to hand to a Prisma `Json` column.
 *
 * Serialising first collapses the things a Prisma row carries that JSON has no
 * type for — `Decimal` (which `db.ts` has taught to emit a number) and `Date`
 * (an ISO string) — and drops redacted keys on the way through.
 *
 * Returns `undefined`, not `null`, when there is nothing to store: Prisma
 * distinguishes a JSON `null` value from an absent column, and an omitted
 * field is the one that leaves the column NULL.
 */
function sanitize(value: unknown): Prisma.InputJsonValue | undefined {
  if (value === undefined || value === null) return undefined;

  try {
    const plain = JSON.parse(JSON.stringify(value));
    return strip(plain) as Prisma.InputJsonValue;
  } catch {
    return { unserializable: String(value) };
  }
}

function strip(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(strip);

  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value)) {
      out[key] = isRedacted(key) ? '[redacted]' : strip(inner);
    }
    return out;
  }

  return value;
}

/**
 * The subset of `before`/`after` that actually changed.
 *
 * Storing whole rows makes an update entry unreadable — the reader has to
 * diff two twenty-field objects by eye to find the one field that moved. Only
 * differing keys are kept, so `vendor.updated` shows exactly what was updated.
 */
export function changedFields<T extends Record<string, unknown>>(
  before: T,
  after: Partial<T>
): { before: Record<string, unknown>; after: Record<string, unknown> } {
  const beforeChanged: Record<string, unknown> = {};
  const afterChanged: Record<string, unknown> = {};

  for (const key of Object.keys(after)) {
    const from = before[key];
    const to = after[key];
    if (JSON.stringify(from ?? null) === JSON.stringify(to ?? null)) continue;
    beforeChanged[key] = from ?? null;
    afterChanged[key] = to ?? null;
  }

  return { before: beforeChanged, after: afterChanged };
}

function clientIp(request: Request | null | undefined): string | null {
  if (!request) return null;

  // The left-most entry of X-Forwarded-For is the client as seen by the first
  // proxy. Anything after it is infrastructure.
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }

  return request.headers.get('x-real-ip');
}

/**
 * Write one entry.
 *
 * Awaited rather than fired and forgotten: these are low-volume actions, and an
 * audit write that may or may not have landed is not evidence of anything.
 *
 * It never throws. A failed log must not turn a completed suspension into a
 * 500 that tells the operator it did not happen — but the entry is echoed to
 * stderr so it still exists somewhere the log shipper will see.
 */
export async function recordAudit(entry: AuditEntryInput): Promise<void> {
  const row = {
    actorId: entry.actor?.id ?? null,
    actorEmail: entry.actor?.email ?? null,
    actorRole: entry.actor?.role ?? null,
    impersonating: entry.actor?.impersonating ?? false,
    impersonatedUserId: entry.actor?.impersonatedUserId ?? null,
    action: entry.action,
    targetType: entry.target.type,
    targetId: entry.target.id,
    targetLabel: entry.target.label ?? null,
    before: sanitize(entry.before),
    after: sanitize(entry.after),
    ip: clientIp(entry.request),
    userAgent: entry.request?.headers.get('user-agent') ?? null,
    vendorId: entry.vendor?.id ?? null,
    vendorSubdomain: entry.vendor?.subdomain ?? null,
  };

  try {
    await db.auditLog.create({ data: row });
  } catch (error) {
    console.error(
      JSON.stringify({
        level: 'error',
        msg: 'audit.write_failed',
        error: error instanceof Error ? error.message : String(error),
        entry: row,
      })
    );
  }
}
