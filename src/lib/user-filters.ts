import type { Prisma, UserRole } from '@prisma/client';

import { parseSort } from '@/lib/query-params';
import { RESTAURANT_ACCOUNTS } from '@/lib/restaurant-accounts';

/**
 * How the admin's customer list is narrowed.
 *
 * One builder, shared by `GET /api/admin/users` and the CSV export, for the
 * same reason the order list has one: an export whose rows quietly differ from
 * the screen they were taken from is worse than no export.
 *
 * **Two questions, asked separately.** Whether an account may sign in is
 * `User.disabledAt`. Whether the person confirmed their email address is
 * `User.emailVerifiedAt`. One flag used to stand for both, so a disabled
 * account was shown as merely awaiting confirmation.
 */

export const USER_SORTABLE_FIELDS = [
  'createdAt',
  'name',
  'email',
  'role',
] as const;

/** Roles a vendor's own user list can contain. */
export const USER_ROLES: UserRole[] = [
  'CUSTOMER',
  'VENDOR_STAFF',
  'VENDOR_OWNER',
];

/** What the admin calls each of them. */
export const ROLE_LABELS: Record<string, string> = {
  CUSTOMER: 'Customer',
  VENDOR_STAFF: 'Staff',
  VENDOR_OWNER: 'Owner',
};

export const USER_STATUS_FILTERS = {
  all: 'Any status',
  enabled: 'Enabled',
  disabled: 'Disabled',
  unconfirmed: 'Email not confirmed',
} as const;

export type UserStatusFilter = keyof typeof USER_STATUS_FILTERS;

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
export function buildUserWhere(
  searchParams: URLSearchParams
): Prisma.UserWhereInput {
  const where: Prisma.UserWhereInput = { ...RESTAURANT_ACCOUNTS };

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
    if (status === 'enabled') where.disabledAt = null;
    if (status === 'disabled') where.disabledAt = { not: null };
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
