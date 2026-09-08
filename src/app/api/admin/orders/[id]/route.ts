import { withVendor } from '@/lib/request-context';
import { AuditAction, changedFields, recordAudit } from '@/lib/audit';
import { NextRequest, NextResponse } from 'next/server';
import { NotificationService } from '@/lib/notifications';

type PaymentStatus =
  | 'PENDING'
  | 'PROCESSING'
  | 'COMPLETED'
  | 'FAILED'
  | 'REFUNDED';

type OrderStatus =
  | 'PENDING'
  | 'CONFIRMED'
  | 'PREPARING'
  | 'READY'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

export const GET = withVendor(
  { capability: 'orders:read' },
  async (request: NextRequest, { db }) => {
    try {
      // Extract order ID from URL path
      const url = new URL(request.url);
      const pathSegments = url.pathname.split('/');
      const id = pathSegments[pathSegments.length - 1];

      const order = await db.order.findFirst({
        where: { id },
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
                  id: true,
                  name: true,
                  description: true,
                  image: true,
                  basePrice: true,
                  category: {
                    select: {
                      name: true,
                    },
                  },
                },
              },
            },
          },
          deliveryAddress: true,
        },
      });

      if (!order) {
        return NextResponse.json(
          {
            success: false,
            error: 'Order not found',
          },
          { status: 404 }
        );
      }

      return NextResponse.json({
        success: true,
        data: order,
      });
    } catch (error) {
      console.error('Admin order fetch error:', error);
      return NextResponse.json(
        {
          success: false,
          error: 'Failed to fetch order details',
        },
        { status: 500 }
      );
    }
  }
);

export const PATCH = withVendor(
  { capability: 'orders:write' },
  async (request: NextRequest, { db, vendor, actor }) => {
    try {
      // Extract order ID from URL path
      const url = new URL(request.url);
      const pathSegments = url.pathname.split('/');
      const id = pathSegments[pathSegments.length - 1];

      const body = await request.json();
      const { status, estimatedDelivery, specialInstructions, paymentStatus } =
        body;

      // Validate status if provided
      const validStatuses: OrderStatus[] = [
        'PENDING',
        'CONFIRMED',
        'PREPARING',
        'READY',
        'OUT_FOR_DELIVERY',
        'DELIVERED',
        'CANCELLED',
      ];

      if (status && !validStatuses.includes(status)) {
        return NextResponse.json(
          {
            success: false,
            error: 'Invalid order status',
          },
          { status: 400 }
        );
      }

      // Payment is arranged out of band — cash, e-transfer or card on delivery —
      // so staff record here that it actually arrived. Without this the column
      // stayed PENDING forever and there was no record of who had paid.
      const validPaymentStatuses: PaymentStatus[] = [
        'PENDING',
        'PROCESSING',
        'COMPLETED',
        'FAILED',
        'REFUNDED',
      ];

      if (paymentStatus && !validPaymentStatuses.includes(paymentStatus)) {
        return NextResponse.json(
          { success: false, error: 'Invalid payment status' },
          { status: 400 }
        );
      }

      // Check if order exists within this vendor
      const existingOrder = await db.order.findFirst({
        where: { id },
        include: {
          customer: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
        },
      });

      if (!existingOrder) {
        return NextResponse.json(
          {
            success: false,
            error: 'Order not found',
          },
          { status: 404 }
        );
      }

      // Update order
      const updateData: {
        updatedAt: Date;
        status?: OrderStatus;
        estimatedDelivery?: Date;
        specialInstructions?: string | null;
        paymentStatus?: PaymentStatus;
      } = {
        updatedAt: new Date(),
      };

      if (paymentStatus) {
        updateData.paymentStatus = paymentStatus;
      }

      if (status) {
        updateData.status = status;
      }

      if (estimatedDelivery) {
        updateData.estimatedDelivery = new Date(estimatedDelivery);
      }

      if (specialInstructions !== undefined) {
        updateData.specialInstructions = specialInstructions;
      }

      const updatedOrder = await db.order.update({
        where: { id },
        data: updateData,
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
                },
              },
            },
          },
          deliveryAddress: true,
        },
      });

      // Send notification to customer about status change
      if (status && status !== existingOrder.status) {
        try {
          await NotificationService.sendOrderStatusNotification({
            orderId: updatedOrder.id,
            orderNumber: updatedOrder.orderNumber,
            customerEmail: updatedOrder.customer.email,
            customerName: updatedOrder.customer.name,
            status: updatedOrder.status,
            estimatedDelivery: updatedOrder.estimatedDelivery || undefined,
            deliveryAddress: updatedOrder.deliveryAddress || undefined,
          });
        } catch (notificationError) {
          console.error(
            'Failed to send status notification:',
            notificationError
          );
          // Don't fail the order update if notification fails
        }
      }

      const diff = changedFields(
        existingOrder as unknown as Record<string, unknown>,
        updateData as unknown as Record<string, unknown>
      );

      await recordAudit({
        // A payment marked paid by hand is the entry a dispute turns on, so it
        // is named separately from an ordinary kitchen status move.
        action:
          paymentStatus && paymentStatus !== existingOrder.paymentStatus
            ? AuditAction.OrderPaymentStatusChanged
            : AuditAction.OrderStatusChanged,
        actor,
        request,
        vendor: { id: vendor.id, subdomain: vendor.subdomain },
        target: {
          type: 'Order',
          id: updatedOrder.id,
          label: updatedOrder.orderNumber,
        },
        before: diff.before,
        after: diff.after,
      });

      return NextResponse.json({
        success: true,
        data: updatedOrder,
        message: 'Order updated successfully',
      });
    } catch (error) {
      console.error('Admin order update error:', error);
      return NextResponse.json(
        {
          success: false,
          error: 'Failed to update order',
        },
        { status: 500 }
      );
    }
  }
);
