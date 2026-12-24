'use client';

import Link from 'next/link';

import { vendorInitials } from '@/components/admin/admin-identity';
import { cn } from '@/lib/utils';
import { useAdminDashboardStats } from '@/hooks/queries/use-admin-queries';
import { orderedDishName } from '@/lib/order-items';
import { ORDER_STATUS_LABELS } from '@/lib/order-status';
import { useCurrency } from '@/hooks/use-currency';

const statusColors: Record<string, string> = {
  PENDING: 'bg-yellow-100 text-yellow-700',
  CONFIRMED: 'bg-blue-100 text-blue-700',
  PREPARING: 'bg-orange-100 text-orange-700',
  READY: 'bg-purple-100 text-purple-700',
  OUT_FOR_DELIVERY: 'bg-indigo-100 text-indigo-700',
  DELIVERED: 'bg-green-100 text-green-700',
  CANCELLED: 'bg-red-100 text-red-700',
};

export function RecentOrders() {
  const { formatIn } = useCurrency();
  const { data, isLoading: loading } = useAdminDashboardStats();
  const orders = data?.recentOrders || [];

  const formatOrderItems = (items: (typeof orders)[number]['items']) =>
    items.map(item => `${item.quantity}x ${orderedDishName(item)}`).join(', ');

  if (loading) {
    return (
      <div className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-gray-100 p-6">
          <div className="h-6 w-32 animate-pulse rounded bg-gray-200"></div>
          <div className="h-8 w-24 animate-pulse rounded bg-gray-200"></div>
        </div>
        <div className="p-6">
          {Array.from({ length: 5 }).map((_, index) => (
            <div
              key={index}
              className="flex animate-pulse items-center gap-4 py-4"
            >
              <div className="h-8 w-8 rounded-full bg-gray-200"></div>
              <div className="flex-1 space-y-2">
                <div className="h-4 w-24 rounded bg-gray-200"></div>
                <div className="h-3 w-48 rounded bg-gray-200"></div>
              </div>
              <div className="h-6 w-16 rounded-full bg-gray-200"></div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
      <div className="flex items-center justify-between border-b border-gray-100 p-6">
        <h3 className="text-lg font-bold text-gray-900">Recent Orders</h3>
        <Link
          href="/admin/orders"
          className="text-primary text-sm font-semibold hover:underline"
        >
          View all
        </Link>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead className="bg-gray-50 text-xs font-semibold tracking-wider text-gray-500 uppercase">
            <tr>
              <th className="px-6 py-4">Order ID</th>
              <th className="px-6 py-4">Customer</th>
              <th className="px-6 py-4">Items</th>
              <th className="px-6 py-4">Total</th>
              <th className="px-6 py-4">Status</th>
              <th className="px-6 py-4 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {orders.length > 0 ? (
              orders.map(order => (
                <tr
                  key={order.id}
                  className="transition-colors hover:bg-gray-50/50"
                >
                  <td className="px-6 py-4 text-sm font-bold text-gray-900">
                    {order.orderNumber}
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-3">
                      <span
                        aria-hidden="true"
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gray-100 text-xs font-semibold text-gray-600"
                      >
                        {vendorInitials(order.customer.name)}
                      </span>
                      <span className="text-sm font-medium text-gray-700">
                        {order.customer.name}
                      </span>
                    </div>
                  </td>
                  <td className="max-w-50 truncate px-6 py-4 text-sm text-gray-600">
                    {formatOrderItems(order.items)}
                  </td>
                  <td className="px-6 py-4 text-sm font-bold text-gray-900">
                    {formatIn(order.total, order.currency)}
                  </td>
                  <td className="px-6 py-4">
                    <span
                      className={cn(
                        'rounded-full px-2.5 py-1 text-xs font-bold',
                        statusColors[order.status] ||
                          'bg-gray-100 text-gray-700'
                      )}
                    >
                      {ORDER_STATUS_LABELS[order.status]}
                    </span>
                  </td>
                  <td className="px-6 py-4 text-right">
                    <Link
                      href={`/admin/orders/${order.id}`}
                      aria-label={`View order ${order.orderNumber}`}
                      className="text-primary text-sm font-semibold hover:underline"
                    >
                      View
                    </Link>
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={6} className="px-6 py-8 text-center text-gray-500">
                  No recent orders found
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
