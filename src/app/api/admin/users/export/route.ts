import { NextRequest, NextResponse } from 'next/server';

import { AuditAction, recordAudit } from '@/lib/audit';
import { csvDateStamp, toCsv } from '@/lib/csv';
import { buildUserSort, buildUserWhere } from '@/lib/user-filters';
import { withVendor } from '@/lib/request-context';

/**
 * The customers the operator is looking at, as a spreadsheet.
 *
 * "Export Users" has been on `/admin/customers` since it was built, with no
 * handler and no endpoint behind it. This is the endpoint, and it applies the
 * same filters as the list — `buildUserWhere` is shared.
 *
 * Gated on `customers:read` like the list itself. Deliberately **not** on a
 * write capability: reading the list and downloading the same rows are the
 * same act, and requiring more for the download would only push people to
 * copy the screen by hand.
 *
 * No password hashes, no tokens, no addresses. The order count is included
 * because it is the one number that makes this list useful commercially, and
 * it costs nothing extra.
 */

const MAX_ROWS = 5000;

const HEADERS = [
  'Name',
  'Email',
  'Phone',
  'Role',
  'Account',
  'Email confirmed',
  'Orders',
  'Joined',
] as const;

export const GET = withVendor(
  { capability: 'customers:read' },
  async (request: NextRequest, { db, vendor, actor }) => {
    const where = buildUserWhere(request.nextUrl.searchParams);
    const sort = buildUserSort(request.nextUrl.searchParams);

    const users = await db.user.findMany({
      where,
      orderBy: { [sort.field]: sort.order },
      take: MAX_ROWS,
      select: {
        name: true,
        email: true,
        phone: true,
        role: true,
        isVerified: true,
        emailVerifiedAt: true,
        createdAt: true,
        _count: { select: { orders: true } },
      },
    });

    const rows = users.map(user => [
      user.name,
      user.email,
      user.phone ?? '',
      user.role,
      // `isVerified` is the enabled flag, whatever its name says. Spelling it
      // out here stops the export repeating the confusion the UI had.
      user.isVerified ? 'Enabled' : 'Disabled',
      user.emailVerifiedAt ? user.emailVerifiedAt.toISOString() : 'No',
      user._count.orders,
      user.createdAt.toISOString(),
    ]);

    // A bulk read of names, emails and phone numbers leaves a trail, like the
    // order export and every other privileged action.
    await recordAudit({
      action: AuditAction.CustomersExported,
      actor,
      request,
      vendor: { id: vendor.id, subdomain: vendor.subdomain },
      target: { type: 'User', id: 'export', label: `${rows.length} customers` },
      after: {
        rows: rows.length,
        truncated: rows.length === MAX_ROWS,
        search: request.nextUrl.searchParams.get('search') || null,
        role: request.nextUrl.searchParams.get('role') || null,
        status: request.nextUrl.searchParams.get('status') || null,
      },
    });

    const filename = `customers-${vendor.subdomain}-${csvDateStamp()}.csv`;

    return new NextResponse(toCsv(HEADERS, rows), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  }
);
