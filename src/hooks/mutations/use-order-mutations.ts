import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { apiPost, apiPatch } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import { ORDER_STATUS_LABELS } from '@/lib/order-status';
import type {
  BulkOrderStatusChange,
  Order,
  OrderStatus,
  OrderStatusChange,
  PlacedOrder,
  SelectedCustomization,
} from '@/types';

/**
 * Mirrors `createOrderSchema` in /api/orders. Prices, totals and the customer
 * are resolved server-side and must not be sent.
 */
interface CreateOrderData {
  /** The same for every attempt at one checkout. See `Order.checkoutKey`. */
  checkoutKey: string;
  items: Array<{
    menuItemId: string;
    quantity: number;
    customizations?: SelectedCustomization[];
    specialInstructions?: string | null;
  }>;
  deliveryType: 'DELIVERY' | 'PICKUP';
  deliveryAddressId?: string;
  scheduledFor?: string;
  specialInstructions?: string;
}

/**
 * Mutation hook for creating new orders
 * Automatically invalidates order queries on success
 */
export function useCreateOrder() {
  const queryClient = useQueryClient();
  const router = useRouter();

  return useMutation({
    mutationFn: async (data: CreateOrderData) => {
      return apiPost<PlacedOrder>('/api/orders', data);
    },
    onSuccess: order => {
      queryClient.invalidateQueries({ queryKey: queryKeys.orders.all });

      if (order.alreadyPlaced) {
        // The customer may have changed something since, so point at what the
        // restaurant actually has.
        toast.info('This order had already gone through', {
          description: `Check the details of ${order.orderNumber} below.`,
        });
      } else {
        toast.success('Order placed successfully!', {
          description: `Order ${order.orderNumber} has been sent to the restaurant.`,
        });
      }

      // Navigate to order confirmation
      router.push(`/order-confirmation?orderId=${order.id}`);
    },
    onError: (error: Error) => {
      toast.error('Failed to create order', {
        description: error.message || 'Please try again.',
      });
    },
  });
}

/**
 * Mutation hook for updating order status (admin side)
 * With optimistic update for instant UI feedback
 */
export function useUpdateOrderStatus() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      orderId,
      status,
    }: {
      orderId: string;
      status: OrderStatus;
    }) => {
      return apiPatch<OrderStatusChange>(`/api/admin/orders/${orderId}`, {
        status,
      });
    },
    // Optimistic update - update UI immediately before server responds
    onMutate: async ({ orderId, status }) => {
      // Cancel outgoing refetches
      await queryClient.cancelQueries({
        queryKey: queryKeys.admin.orders.all(),
      });

      // Snapshot previous value
      const previousOrders = queryClient.getQueryData(
        queryKeys.admin.orders.all()
      );

      // Optimistically update to new value
      queryClient.setQueryData<{ orders: Order[] }>(
        queryKeys.admin.orders.all(),
        old => {
          if (!old?.orders) return old;

          return {
            ...old,
            orders: old.orders.map((order: Order) =>
              order.id === orderId ? { ...order, status } : order
            ),
          };
        }
      );

      return { previousOrders };
    },
    onSuccess: (order, { orderId }) => {
      // Invalidate and refetch
      queryClient.invalidateQueries({
        queryKey: queryKeys.admin.orders.all(),
      });
      queryClient.invalidateQueries({
        queryKey: queryKeys.admin.orders.detail(orderId),
      });
      queryClient.invalidateQueries({
        queryKey: queryKeys.admin.orders.stats(),
      });

      toast.success('Order status updated', {
        description: `${order.orderNumber} is now ${ORDER_STATUS_LABELS[order.status].toLowerCase()}.`,
      });
    },
    onError: (error: Error, variables, context) => {
      // Rollback optimistic update on error
      if (context?.previousOrders) {
        queryClient.setQueryData(
          queryKeys.admin.orders.all(),
          context.previousOrders
        );
      }

      toast.error('Failed to update order status', {
        description: error.message || 'Please try again.',
      });
    },
    onSettled: () => {
      // Always refetch after error or success
      queryClient.invalidateQueries({
        queryKey: queryKeys.admin.orders.all(),
      });
    },
  });
}

/**
 * Mutation hook for bulk updating order status
 */
export function useBulkUpdateOrderStatus() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      orderIds,
      status,
    }: {
      orderIds: string[];
      status: OrderStatus;
    }) => {
      return apiPatch<BulkOrderStatusChange>('/api/admin/orders', {
        orderIds,
        status,
        bulkAction: true,
      });
    },
    onSuccess: ({ updated, skipped }, { status }) => {
      // Invalidate all order-related queries
      queryClient.invalidateQueries({
        queryKey: queryKeys.admin.orders.all(),
      });
      queryClient.invalidateQueries({
        queryKey: queryKeys.admin.orders.stats(),
      });

      const label = ORDER_STATUS_LABELS[status].toLowerCase();
      const left = `${skipped.length} could not be marked ${label} from where they are.`;

      // The server moves the orders it can and names the rest, so "success"
      // alone would hide an order that is still waiting.
      if (updated === 0) {
        toast.error('No orders updated', {
          description: skipped.length ? left : `Already ${label}.`,
        });
      } else {
        toast.success(`${updated} marked ${label}`, {
          description: skipped.length ? left : undefined,
        });
      }
    },
    onError: (error: Error) => {
      toast.error('Failed to update orders', {
        description: error.message || 'Please try again.',
      });
    },
  });
}
