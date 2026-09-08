import { withVendor } from '@/lib/request-context';
import { AuditAction, recordAudit } from '@/lib/audit';
import { NextRequest, NextResponse, after } from 'next/server';
import { z } from 'zod';
import { NotificationService } from '@/lib/notifications';
import { parsePagination, parseSort, paginationMeta } from '@/lib/query-params';

type OrderStatus =
  | 'PENDING'
  | 'CONFIRMED'
  | 'PREPARING'
  | 'READY'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

const SORTABLE_FIELDS = [
  'createdAt',
  'updatedAt',
  'orderNumber',
  'total',
  'status',
] as const;

export const GET = withVendor(
  { capability: 'orders:read' },
  async (request: NextRequest, { db }) => {
    try {
      const { searchParams } = new URL(request.url);
      const pagination = parsePagination(searchParams, 20);
      const { limit, skip } = pagination;
      const search = searchParams.get('search') || '';
      const status = searchParams.get('status') || '';
      // Only these columns may be sorted on; anything else fell through to
      // Prisma as an unknown field and surfaced as a 500.
      const sort = parseSort(searchParams, SORTABLE_FIELDS, 'createdAt');

      // Build where clause with vendor filter
      const where: {
        OR?: Array<{
          orderNumber?: { contains: string; mode: 'insensitive' };
          customer?: {
            OR: Array<{
              name?: { contains: string; mode: 'insensitive' };
              email?: { contains: string; mode: 'insensitive' };
            }>;
          };
        }>;
        status?: OrderStatus;
      } = {};

      // Search by order number or customer name/email
      if (search) {
        where.OR = [
          {
            orderNumber: {
              contains: search,
              mode: 'insensitive',
            },
          },
          {
            customer: {
              OR: [
                {
                  name: {
                    contains: search,
                    mode: 'insensitive',
                  },
                },
                {
                  email: {
                    contains: search,
                    mode: 'insensitive',
                  },
                },
              ],
            },
          },
        ];
      }

      // Filter by status
      if (status && status !== 'all') {
        where.status = status as OrderStatus;
      }

      // Get orders with pagination
      const [orders, totalCount] = await Promise.all([
        db.order.findMany({
          where,
          include: {
            customer: {
              select: {
                id: true,
                name: true,
                email: true,
                phone: true,
              },
            },
            items: {
              include: {
                menuItem: {
                  select: {
                    name: true,
                    image: true,
                  },
                },
              },
            },
            deliveryAddress: true,
          },
          orderBy: { [sort.field]: sort.order },
          skip,
          take: limit,
        }),
        db.order.count({ where }),
      ]);

      return NextResponse.json({
        success: true,
        data: {
          orders,
          pagination: paginationMeta(pagination, totalCount),
        },
      });
    } catch (error) {
      console.error('Admin orders fetch error:', error);
      return NextResponse.json(
        {
          success: false,
          error: 'Failed to fetch orders',
        },
        { status: 500 }
      );
    }
  }
);

const bulkUpdateSchema = z.object({
  orderIds: z
    .array(z.string().min(1))
    .min(1, 'At least one order is required')
    .max(100, 'Too many orders in one update'),
  status: z.enum([
    'PENDING',
    'CONFIRMED',
    'PREPARING',
    'READY',
    'OUT_FOR_DELIVERY',
    'DELIVERED',
    'CANCELLED',
  ]),
  bulkAction: z.literal(true),
});

/**
 * Which statuses an order may move to from where it is.
 *
 * Without this an order could be pushed from DELIVERED back to PENDING, which
 * no kitchen workflow allows and which re-triggers customer notifications.
 * DELIVERED and CANCELLED are terminal.
 */
const ALLOWED_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  PENDING: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['READY', 'CANCELLED'],
  READY: ['OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'],
  OUT_FOR_DELIVERY: ['DELIVERED', 'CANCELLED'],
  DELIVERED: [],
  CANCELLED: [],
};

export const PATCH = withVendor(
  { capability: 'orders:write' },
  async (request: NextRequest, { db, vendor, actor }) => {
    try {
      const body = await request.json();
      const { orderIds, status } = bulkUpdateSchema.parse(body);

      // Read the current state first: it decides which orders may move and who
      // needs telling.
      const ordersBeforeUpdate = await db.order.findMany({
        where: { id: { in: orderIds } },
        include: {
          customer: { select: { name: true, email: true } },
          deliveryAddress: true,
        },
      });

      // Split into movable and not, rather than failing the whole batch — an
      // admin selecting twenty orders should not be blocked by one already
      // delivered.
      const movable = ordersBeforeUpdate.filter(
        order =>
          order.status !== status &&
          ALLOWED_TRANSITIONS[order.status as OrderStatus].includes(status)
      );
      const rejected = ordersBeforeUpdate.filter(
        order => order.status !== status && !movable.includes(order)
      );

      const updatedOrders = movable.length
        ? await db.order.updateMany({
            where: { id: { in: movable.map(o => o.id) } },
            data: { status, updatedAt: new Date() },
          })
        : { count: 0 };

      // Notifications go out after the response. Sending them inline meant one
      // awaited Resend call per order in sequence — a hundred-order update made
      // a hundred serial network calls and exceeded the function timeout, after
      // the rows had already been written.
      if (movable.length) {
        after(async () => {
          const results = await Promise.allSettled(
            movable.map(order =>
              NotificationService.sendOrderStatusNotification({
                orderId: order.id,
                orderNumber: order.orderNumber,
                customerEmail: order.customer.email,
                customerName: order.customer.name,
                status,
                estimatedDelivery: order.estimatedDelivery || undefined,
                deliveryAddress: order.deliveryAddress || undefined,
              })
            )
          );

          const failed = results.filter(r => r.status === 'rejected').length;
          if (failed) {
            console.error(
              JSON.stringify({
                level: 'error',
                msg: 'bulk_status_notifications_failed',
                failed,
                total: movable.length,
              })
            );
          }
        });
      }

      if (movable.length) {
        await recordAudit({
          action: AuditAction.OrderBulkStatusChanged,
          actor,
          request,
          vendor: { id: vendor.id, subdomain: vendor.subdomain },
          target: {
            type: 'Order',
            id: movable.map(order => order.id).join(','),
            label: `${movable.length} order(s) → ${status}`,
          },
          // One entry for the batch, listing each order and where it came from,
          // rather than N entries that have to be reassembled to see what the
          // operator actually did.
          before: {
            orders: movable.map(order => ({
              id: order.id,
              orderNumber: order.orderNumber,
              status: order.status,
            })),
          },
          after: { status, updated: updatedOrders.count },
        });
      }

      return NextResponse.json({
        success: true,
        data: {
          updated: updatedOrders.count,
          updatedCount: updatedOrders.count,
          skipped: rejected.map(order => ({
            id: order.id,
            orderNumber: order.orderNumber,
            status: order.status,
            reason: `Cannot move from ${order.status} to ${status}`,
          })),
        },
        message:
          rejected.length > 0
            ? `Updated ${updatedOrders.count} orders; ${rejected.length} could not move to ${status}.`
            : `Successfully updated ${updatedOrders.count} orders`,
      });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return NextResponse.json(
          {
            success: false,
            error: 'Invalid bulk action request',
            details: error.issues,
          },
          { status: 400 }
        );
      }

      console.error('Admin orders update error:', error);
      return NextResponse.json(
        {
          success: false,
          error: 'Failed to update orders',
        },
        { status: 500 }
      );
    }
  }
);
