import type { UserRole } from '@prisma/client';

/**
 * What each role may actually do.
 *
 * Roles answer "who is this"; handlers need "may they do this". Keeping the
 * second question in one table means adding a role — or moving one permission
 * between roles — is an edit here rather than a hunt through every route for
 * a hard-coded role name. That hunt is not hypothetical: `/api/admin/users` carried
 * three hand-rolled copies of that check, and all three wrongly excluded the
 * platform admin.
 *
 * Routes declare the capability they need, so the reason for a 403 is written
 * at the point of use:
 *
 * ```ts
 * export const POST = withVendor({ capability: 'menu:write' }, handler);
 * ```
 */

export type Capability =
  /** See the order queue and order detail. */
  | 'orders:read'
  /** Move an order through the kitchen, record payment. */
  | 'orders:write'
  | 'menu:read'
  /** Create, edit and delete menu items and categories. */
  | 'menu:write'
  /** Mark an item sold out or back on — the day-to-day half of `menu:write`. */
  | 'menu:availability'
  | 'packages:read'
  | 'packages:write'
  /** See this vendor's diners and their order history. */
  | 'customers:read'
  /** Invite, re-role and remove staff. */
  | 'staff:manage'
  /** Change branding, business details and opening hours. */
  | 'settings:write'
  /** Change plan, payment method, see invoices. */
  | 'billing:manage'
  /** Close the account. */
  | 'vendor:delete';

/** Everything a floor employee needs to run a shift, and nothing else. */
const VENDOR_STAFF: readonly Capability[] = [
  'orders:read',
  'orders:write',
  'menu:read',
  'menu:availability',
  'packages:read',
  'customers:read',
];

/**
 * The owner is staff plus everything that changes the shape of the business:
 * what is on the menu, who works here, how the store looks, and what it pays.
 */
const VENDOR_OWNER: readonly Capability[] = [
  ...VENDOR_STAFF,
  'menu:write',
  'packages:write',
  'staff:manage',
  'settings:write',
  'billing:manage',
  'vendor:delete',
];

/**
 * The platform operator can reach every vendor capability — but note that
 * `withVendor` binds them to one vendor at a time, and every privileged write
 * they make is audited. Cross-vendor endpoints use `requirePlatformAdmin`
 * instead, which is deliberately a different door.
 */
const PLATFORM_ADMIN: readonly Capability[] = VENDOR_OWNER;

const CAPABILITIES: Record<UserRole, readonly Capability[]> = {
  CUSTOMER: [],
  VENDOR_STAFF,
  VENDOR_OWNER,
  PLATFORM_ADMIN,
};

/** Whether `role` holds `capability`. */
export function can(
  role: UserRole | null | undefined,
  capability: Capability
): boolean {
  if (!role) return false;
  return CAPABILITIES[role]?.includes(capability) ?? false;
}

/** Whether `role` holds every one of `capabilities`. */
export function canAll(
  role: UserRole | null | undefined,
  capabilities: readonly Capability[]
): boolean {
  return capabilities.every(capability => can(role, capability));
}

/** Everything `role` may do. Useful for sending the set to the client. */
export function capabilitiesFor(
  role: UserRole | null | undefined
): readonly Capability[] {
  if (!role) return [];
  return CAPABILITIES[role] ?? [];
}

/**
 * Whether this role belongs in the vendor admin at all.
 *
 * The coarse gate — middleware uses it to decide whether `/admin/*` is even
 * worth rendering. What they can do once inside is `can()`.
 */
export function isVendorAdminRole(role: UserRole | string | null): boolean {
  return (
    role === 'VENDOR_STAFF' ||
    role === 'VENDOR_OWNER' ||
    role === 'PLATFORM_ADMIN'
  );
}
