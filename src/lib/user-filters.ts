import type { UserRole } from '@prisma/client';

import { parseSort } from '@/lib/query-params';

/**
 * How the admin's customer list is narrowed.
 *
 * One builder, shared by `GET /api/admin/users` and the CSV export, for the
 * same reason the order list has one: an export whose rows quietly differ from
 * the screen they were taken from is worse than no export.
 *
 * **The status vocabulary is the interesting part.** `User.isVerified` does not
 * mean what it says — it is the account **enabled/disabled** flag that the
 * admin's activate toggle writes. Whether someone confirmed their email address
 * is `User.emailVerifiedAt`. The two had been conflated: the table rendered
 * `isVerified ? 'Active' : 'Pending'`, and the filter offered "Active",
 * "Inactive" and "Pending" while the query was `isVerified = (status ===
 * 'active')` — so *Inactive* and *Pending* returned byte-identical results and
 * a disabled account was labelled as merely awaiting confirmation.
 *
 * They are separate questions and are now asked separately.
 */

export const USER_SORTABLE_FIELDS = [
  'createdAt',
  'name',
  'email',
  'role',
  'isVerified',
] as const;

/** Roles a vendor's own user list can contain. */
export const USER_ROLES: UserRole[] = [
  'CUSTOMER',
  'VENDOR_STAFF',
  'VENDOR_OWNER',
  'PLATFORM_ADMIN',
];

export const USER_STATUS_FILTERS = {
  all: 'Any status',
  enabled: 'Enabled',
  disabled: 'Disabled',
  unconfirmed: 'Email not confirmed',
} as const;

export type UserStatusFilter = keyof typeof USER_STATUS_FILTERS;

export interface UserWhere {
  OR?: Array<{
    name?: { contains: string; mode: 'insensitive' };
    email?: { contains: string; mode: 'insensitive' };
    id?: { contains: string; mode: 'insensitive' };
  }>;
  role?: UserRole;
  isVerified?: boolean;
  emailVerifiedAt?: null;
}

function isUserRole(value: string): value is UserRole {
  return (USER_ROLES as string[]).includes(value);
}

function isStatusFilter(value: string): value is UserStatusFilter {
  return Object.prototype.hasOwnProperty.call(USER_STATUS_FILTERS, value);
}

/**
 * The `where` for a set of admin customer filters.
 *
 * No `vendorId`: callers run on a client already bound to one vendor by
 * `withVendor`, and naming it again throws `VendorScopeError`.
 */
export function buildUserWhere(searchParams: URLSearchParams): UserWhere {
  const where: UserWhere = {};

  const search = (searchParams.get('search') || '').trim();
  if (search) {
    where.OR = [
      { name: { contains: search, mode: 'insensitive' } },
      { email: { contains: search, mode: 'insensitive' } },
      { id: { contains: search, mode: 'insensitive' } },
    ];
  }

  // An unrecognised role previously reached Prisma as an invalid enum member
  // and surfaced as a 500 rather than as "no such filter".
  const role = searchParams.get('role') || 'all';
  if (role !== 'all' && isUserRole(role)) {
    where.role = role;
  }

  const status = searchParams.get('status') || 'all';
  if (isStatusFilter(status) && status !== 'all') {
    if (status === 'enabled') where.isVerified = true;
    if (status === 'disabled') where.isVerified = false;
    // Orthogonal to enabled/disabled: an account can be perfectly usable and
    // still have an address nobody has clicked the link in.
    if (status === 'unconfirmed') where.emailVerifiedAt = null;
  }

  return where;
}

/** The validated sort, defaulting to newest first. */
export function buildUserSort(searchParams: URLSearchParams) {
  return parseSort(searchParams, USER_SORTABLE_FIELDS, 'createdAt');
}
