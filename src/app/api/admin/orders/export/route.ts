import { NextRequest, NextResponse } from 'next/server';

import { AuditAction, recordAudit } from '@/lib/audit';
import { csvDateStamp, toCsv } from '@/lib/csv';
import { buildOrderSort, buildOrderWhere } from '@/lib/order-filters';
import { withVendor } from '@/lib/request-context';

/**
 * The orders the operator is looking at, as a spreadsheet.
 *
 * The admin has had an "Export Orders" button since it was built, with no
 * handler and no endpoint behind it. This is the endpoint.
 *
 * It applies **the same filters as the list** — `buildOrderWhere` is shared —
 * because a download that silently disagrees with the screen it came from is
 * worse than no download. It exports every matching order, not the page on
 * screen: "export" meaning "these twenty rows" is a trap.
 *
 * One row per order, not per line item. A spreadsheet of orders is what gets
 * reconciled against a bank statement; the dish breakdown belongs to the order
 * detail page.
 */

/** A ceiling, so one click cannot try to serialise a year of trading at once. */
const MAX_ROWS = 5000;

const HEADERS = [
  'Order number',
  'Placed at',
  'Status',
  'Payment status',
  'Customer',
  'Email',
  'Phone',
  'Delivery type',
  'Items',
  'Subtotal',
  'Tax',
  'Delivery fee',
  'Tip',
  'Total',
  'Currency',
] as const;

export const GET = withVendor(
  { capability: 'orders:read' },
  async (request: NextRequest, { db, vendor, actor }) => {
    const { searchParams } = new URL(request.url);
    const where = buildOrderWhere(searchParams);
    const sort = buildOrderSort(searchParams);

    const orders = await db.order.findMany({
      where,
      include: {
        customer: { select: { name: true, email: true, phone: true } },
        items: { select: { quantity: true } },
      },
      orderBy: { [sort.field]: sort.order },
      take: MAX_ROWS,
    });

    const rows = orders.map(order => [
      order.orderNumber,
      order.createdAt.toISOString(),
      order.status,
      order.paymentStatus,
      order.customer?.name ?? '',
      order.customer?.email ?? '',
      order.customer?.phone ?? '',
      order.deliveryType,
      order.items.reduce((sum, item) => sum + item.quantity, 0),
      // Bare numbers, not formatted money: a spreadsheet has to be able to
      // add these up. The currency travels in its own column — and it is the
      // ORDER's, so a vendor who switched does not have their history
      // relabelled in the export.
      Number(order.subtotal).toFixed(2),
      Number(order.tax).toFixed(2),
      Number(order.deliveryFee).toFixed(2),
      Number(order.tip).toFixed(2),
      Number(order.total).toFixed(2),
      order.currency,
    ]);

    // Exporting customer names, emails and phone numbers is a bulk read of
    // personal data. It leaves a trail like every other privileged action.
    await recordAudit({
      action: AuditAction.OrdersExported,
      actor,
      request,
      vendor: { id: vendor.id, subdomain: vendor.subdomain },
      target: { type: 'Order', id: 'export', label: `${rows.length} orders` },
      after: {
        rows: rows.length,
        truncated: rows.length === MAX_ROWS,
        search: searchParams.get('search') || null,
        status: searchParams.get('status') || null,
      },
    });

    const filename = `orders-${vendor.subdomain}-${csvDateStamp()}.csv`;

    return new NextResponse(toCsv(HEADERS, rows), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
        // A download of live business data should never be served from a cache.
        'Cache-Control': 'no-store',
      },
    });
  }
);
