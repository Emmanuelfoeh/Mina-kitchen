import { NextResponse } from 'next/server';

import { sendData } from '@/lib/api-response';
import { withVendor } from '@/lib/request-context';
import type { OrderStats } from '@/types';

export const GET = withVendor(
  { capability: 'orders:read' },
  async (_request, { db }) => {
    try {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const placedToday = { createdAt: { gte: today } };

      const [
        totalOrders,
        pendingOrders,
        outForDelivery,
        todayOrders,
        completedOrders,
      ] = await Promise.all([
        db.order.count(),
        db.order.count({ where: { status: 'PENDING' } }),
        db.order.count({ where: { status: 'OUT_FOR_DELIVERY' } }),
        db.order.count({ where: placedToday }),
        db.order.count({ where: { ...placedToday, status: 'DELIVERED' } }),
      ]);

      return sendData<OrderStats>({
        totalOrders,
        pendingOrders,
        outForDelivery,
        todayOrders,
        completedOrders,
      });
    } catch (error) {
      console.error('Order stats fetch error:', error);
      return NextResponse.json(
        { success: false, error: 'Failed to fetch order statistics' },
        { status: 500 }
      );
    }
  }
);
