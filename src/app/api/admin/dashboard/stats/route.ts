import { Prisma } from '@prisma/client';

import { withVendor } from '@/lib/request-context';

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

type RangeKey = keyof typeof RANGES;

function parseRange(value: string | null): RangeKey {
  return value === 'month' || value === 'year' ? value : 'week';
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
      // Get current date for calculations
      const now = new Date();
      const startOfDay = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate()
      );
      const startOfWeek = new Date(startOfDay);
      startOfWeek.setDate(startOfDay.getDate() - startOfDay.getDay());

      // Calculate total revenue
      const totalRevenue = await db.order.aggregate({
        _sum: {
          total: true,
        },
        where: {
          status: {
            in: [
              'CONFIRMED',
              'PREPARING',
              'READY',
              'OUT_FOR_DELIVERY',
              'DELIVERED',
            ],
          },
        },
      });

      // Calculate previous month revenue for comparison
      const previousMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const endOfPreviousMonth = new Date(now.getFullYear(), now.getMonth(), 0);

      const previousMonthRevenue = await db.order.aggregate({
        _sum: {
          total: true,
        },
        where: {
          status: {
            in: [
              'CONFIRMED',
              'PREPARING',
              'READY',
              'OUT_FOR_DELIVERY',
              'DELIVERED',
            ],
          },
          createdAt: {
            gte: previousMonth,
            lte: endOfPreviousMonth,
          },
        },
      });

      // Calculate total orders
      const totalOrders = await db.order.count({
        where: {
          status: {
            not: 'CANCELLED',
          },
        },
      });

      // Calculate previous month orders for comparison
      const previousMonthOrders = await db.order.count({
        where: {
          status: {
            not: 'CANCELLED',
          },
          createdAt: {
            gte: previousMonth,
            lte: endOfPreviousMonth,
          },
        },
      });

      // _sum.total is a Prisma Decimal | null — convert to number for arithmetic.
      const totalRevenueNum = Number(totalRevenue._sum.total ?? 0);
      const prevRevenueNum = Number(previousMonthRevenue._sum.total ?? 0);

      // Calculate average order value
      const avgOrderValue = totalOrders > 0 ? totalRevenueNum / totalOrders : 0;

      // Calculate previous month average for comparison
      const prevMonthAvg =
        previousMonthOrders > 0 ? prevRevenueNum / previousMonthOrders : 0;

      // Count pending deliveries
      const pendingDeliveries = await db.order.count({
        where: {
          status: {
            in: ['CONFIRMED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY'],
          },
          deliveryType: 'DELIVERY',
        },
      });

      // Calculate percentage changes
      const revenueChange =
        prevRevenueNum > 0
          ? ((totalRevenueNum - prevRevenueNum) / prevRevenueNum) * 100
          : 0;

      const ordersChange =
        previousMonthOrders > 0
          ? ((totalOrders - previousMonthOrders) / previousMonthOrders) * 100
          : 0;

      const avgOrderChange =
        prevMonthAvg > 0
          ? ((avgOrderValue - prevMonthAvg) / prevMonthAvg) * 100
          : 0;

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

      // Get popular dishes (top 5 by order count)
      const popularDishes = await db.orderItem.groupBy({
        by: ['menuItemId'],
        where: {
          // OrderItem has no vendorId of its own, so the scoped client cannot
          // filter it — the scope has to be reached through the parent order.
          order: {
            vendorId: vendor.id,
          },
        },
        _count: {
          menuItemId: true,
        },
        _sum: {
          quantity: true,
        },
        orderBy: {
          _count: {
            menuItemId: 'desc',
          },
        },
        take: 5,
      });

      // Get menu item details for popular dishes
      const menuItemIds = popularDishes.map(
        (dish: { menuItemId: string }) => dish.menuItemId
      );
      const menuItems = await db.menuItem.findMany({
        where: {
          id: {
            in: menuItemIds,
          },
        },
        include: {
          category: true,
        },
      });

      // Combine popular dishes with menu item details
      const popularDishesWithDetails = popularDishes.map(
        (dish: {
          menuItemId: string;
          _count: { menuItemId: number };
          _sum: { quantity: number | null };
        }) => {
          const menuItem = menuItems.find(
            (item: { id: string }) => item.id === dish.menuItemId
          );
          return {
            ...menuItem,
            orderCount: dish._count.menuItemId,
            totalQuantity: dish._sum.quantity || 0,
          };
        }
      );

      // Get recent orders (last 10)
      const recentOrders = await db.order.findMany({
        where: {},
        take: 10,
        orderBy: {
          createdAt: 'desc',
        },
        include: {
          customer: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
          items: {
            include: {
              menuItem: {
                select: {
                  name: true,
                },
              },
            },
          },
        },
      });

      return Response.json({
        metrics: {
          totalRevenue: {
            value: totalRevenueNum,
            change: Math.round(revenueChange * 100) / 100,
          },
          totalOrders: {
            value: totalOrders,
            change: Math.round(ordersChange * 100) / 100,
          },
          avgOrderValue: {
            value: Math.round(avgOrderValue * 100) / 100,
            change: Math.round(avgOrderChange * 100) / 100,
          },
          pendingDeliveries: {
            value: pendingDeliveries,
          },
        },
        dailyRevenue,
        range,
        popularDishes: popularDishesWithDetails,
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
