import { Prisma } from '@prisma/client';

import { sendData } from '@/lib/api-response';
import { withVendor } from '@/lib/request-context';
import type { DashboardRange, DashboardStats } from '@/types';

/** Orders that represent money actually taken. */
const REVENUE_STATUSES = [
  'CONFIRMED',
  'PREPARING',
  'READY',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
] as const;

/**
 * The ranges the dashboard's timeframe control offers.
 *
 * The control has existed since the dashboard was built and selected nothing:
 * `activeFrame` was React state that styled the active tab and was never sent
 * anywhere, so Week, Month and Year all rendered the same seven days.
 */
const RANGES = {
  week: { unit: 'day', days: 7 },
  month: { unit: 'day', days: 30 },
  year: { unit: 'month', days: 365 },
} as const;

function parseRange(value: string | null): DashboardRange {
  return value === 'month' || value === 'year' ? value : 'week';
}

/** Percent, to one decimal. Null when there is nothing to compare with. */
function change(now: number, before: number): number | null {
  return before > 0 ? Math.round(((now - before) / before) * 1000) / 10 : null;
}

interface RevenueBucket {
  bucket: Date;
  revenue: number;
  orders: number;
}

export const GET = withVendor(
  { capability: 'orders:read' },
  async (request, { db, vendor }) => {
    try {
      const daysAgo = (days: number) =>
        new Date(Date.now() - days * 86_400_000);
      const lastMonth = { gte: daysAgo(30) };
      const monthBefore = { gte: daysAgo(60), lt: daysAgo(30) };

      const takings = async (createdAt?: Prisma.DateTimeFilter) => {
        const { _sum, _count } = await db.order.aggregate({
          where: { status: { in: [...REVENUE_STATUSES] }, createdAt },
          _sum: { total: true },
          _count: true,
        });
        const revenue = Number(_sum.total ?? 0);
        return { revenue, average: _count > 0 ? revenue / _count : 0 };
      };
      const ordersPlaced = (createdAt?: Prisma.DateTimeFilter) =>
        db.order.count({
          where: { status: { not: 'CANCELLED' }, createdAt },
        });

      const [
        taken,
        takenLastMonth,
        takenMonthBefore,
        placed,
        placedLastMonth,
        placedMonthBefore,
        pendingDeliveries,
      ] = await Promise.all([
        takings(),
        takings(lastMonth),
        takings(monthBefore),
        ordersPlaced(),
        ordersPlaced(lastMonth),
        ordersPlaced(monthBefore),
        db.order.count({
          where: {
            status: {
              in: ['CONFIRMED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY'],
            },
            deliveryType: 'DELIVERY',
          },
        }),
      ]);

      // Revenue per calendar bucket, for the chart.
      //
      // This was `groupBy: ['createdAt']`, which groups by the exact
      // timestamp — and every order has its own, down to the millisecond. So
      // "daily revenue" returned one row per ORDER, and the chart plotted a
      // point per order while labelling each with its weekday. A busy Saturday
      // drew six points all called "Sat".
      //
      // Grouping by a truncated date needs SQL Prisma's query builder cannot
      // express, so this drops to raw. Raw is deliberately NOT scoped by the
      // vendor extension (see `db-scoped.ts`), which is exactly why the
      // vendorId predicate is written out here.
      const range = parseRange(new URL(request.url).searchParams.get('range'));
      const since = new Date(Date.now() - RANGES[range].days * 86_400_000);

      const revenueBuckets = await db.$queryRaw<RevenueBucket[]>`
        SELECT
          date_trunc(${RANGES[range].unit}, "createdAt") AS bucket,
          SUM("total")::float8                          AS revenue,
          COUNT(*)::int                                 AS orders
        FROM "orders"
        WHERE "vendorId" = ${vendor.id}
          AND "createdAt" >= ${since}
          AND "status"::text IN (${Prisma.join([...REVENUE_STATUSES])})
        GROUP BY 1
        ORDER BY 1 ASC
      `;

      const dailyRevenue = revenueBuckets.map(row => ({
        date: new Date(row.bucket).toISOString(),
        revenue: Number(row.revenue) || 0,
        orders: Number(row.orders) || 0,
      }));

      // The five dishes ordered most, with what they brought in. Only orders
      // that count as revenue, or a dish could out-earn the restaurant.
      const popular = await db.orderItem.groupBy({
        by: ['menuItemId'],
        where: {
          // OrderItem has no vendorId of its own, so the scoped client cannot
          // filter it — the scope has to be reached through the parent order.
          order: {
            vendorId: vendor.id,
            status: { in: [...REVENUE_STATUSES] },
          },
        },
        _count: { menuItemId: true },
        _sum: { totalPrice: true },
        orderBy: { _count: { menuItemId: 'desc' } },
        take: 5,
      });
      const dishes = await db.menuItem.findMany({
        where: { id: { in: popular.map(dish => dish.menuItemId) } },
        select: { id: true, name: true, image: true },
      });

      const recentOrders = await db.order.findMany({
        take: 10,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          orderNumber: true,
          status: true,
          total: true,
          currency: true,
          customer: { select: { name: true } },
          items: {
            select: {
              id: true,
              quantity: true,
              dishName: true,
              menuItem: { select: { name: true } },
            },
          },
        },
      });

      return sendData<DashboardStats>({
        metrics: {
          totalRevenue: {
            value: taken.revenue,
            change: change(takenLastMonth.revenue, takenMonthBefore.revenue),
          },
          totalOrders: {
            value: placed,
            change: change(placedLastMonth, placedMonthBefore),
          },
          avgOrderValue: {
            value: Math.round(taken.average * 100) / 100,
            change: change(takenLastMonth.average, takenMonthBefore.average),
          },
          pendingDeliveries: { value: pendingDeliveries },
        },
        dailyRevenue,
        range,
        popularDishes: popular.flatMap(({ menuItemId, _count, _sum }) => {
          const dish = dishes.find(({ id }) => id === menuItemId);
          return dish
            ? {
                ...dish,
                orderCount: _count.menuItemId,
                revenue: Number(_sum.totalPrice ?? 0),
              }
            : [];
        }),
        recentOrders,
      });
    } catch (error) {
      console.error('Dashboard stats error:', error);
      return Response.json(
        { error: 'Failed to fetch dashboard statistics' },
        { status: 500 }
      );
    }
  }
);
