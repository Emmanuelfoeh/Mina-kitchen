import { parseSort } from '@/lib/query-params';

/**
 * How the admin's order list is narrowed.
 *
 * One builder, shared by `GET /api/admin/orders` and the CSV export, because
 * the export's entire value is being the same set of rows the operator is
 * looking at. Two copies of this logic would drift, and the failure would be
 * silent: a spreadsheet that quietly disagrees with the screen it came from.
 */

/** Columns the list may be sorted on. */
export const ORDER_SORTABLE_FIELDS = [
  'createdAt',
  'updatedAt',
  'orderNumber',
  'total',
  'status',
] as const;

export type OrderSortField = (typeof ORDER_SORTABLE_FIELDS)[number];

export type OrderStatusValue =
  | 'PENDING'
  | 'CONFIRMED'
  | 'PREPARING'
  | 'READY'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

export const ORDER_STATUSES: OrderStatusValue[] = [
  'PENDING',
  'CONFIRMED',
  'PREPARING',
  'READY',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'CANCELLED',
];

export interface OrderWhere {
  OR?: Array<{
    orderNumber?: { contains: string; mode: 'insensitive' };
    customer?: {
      OR: Array<{
        name?: { contains: string; mode: 'insensitive' };
        email?: { contains: string; mode: 'insensitive' };
      }>;
    };
  }>;
  status?: OrderStatusValue;
}

function isOrderStatus(value: string): value is OrderStatusValue {
  return (ORDER_STATUSES as string[]).includes(value);
}

/**
 * The `where` for a set of admin order filters.
 *
 * No `vendorId` here on purpose: every caller runs on a client already bound
 * to one vendor by `withVendor`, and naming the vendor again would throw
 * `VendorScopeError`. See `db-scoped.ts`.
 */
export function buildOrderWhere(searchParams: URLSearchParams): OrderWhere {
  const where: OrderWhere = {};

  const search = (searchParams.get('search') || '').trim();
  if (search) {
    where.OR = [
      { orderNumber: { contains: search, mode: 'insensitive' } },
      {
        customer: {
          OR: [
            { name: { contains: search, mode: 'insensitive' } },
            { email: { contains: search, mode: 'insensitive' } },
          ],
        },
      },
    ];
  }

  // `all` is the UI's word for "no filter" and must not reach Prisma as a
  // status — it is not one, and an unknown enum value is a 500.
  const status = searchParams.get('status') || '';
  if (status && status !== 'all' && isOrderStatus(status)) {
    where.status = status;
  }

  return where;
}

/** The validated sort, defaulting to newest first. */
export function buildOrderSort(searchParams: URLSearchParams) {
  return parseSort(searchParams, ORDER_SORTABLE_FIELDS, 'createdAt');
}
