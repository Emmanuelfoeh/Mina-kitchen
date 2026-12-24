'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import {
  CheckCircle,
  MapPin,
  Clock,
  Phone,
  Mail,
  Download,
  ArrowLeft,
  Truck,
  Store,
  RefreshCw,
} from 'lucide-react';
import { useOrder } from '@/hooks/queries/use-order-queries';
import { useCurrency } from '@/hooks/use-currency';
import { useVendorContext } from '@/components/vendor/vendor-provider';
import { describeCustomizations, orderedDishName } from '@/lib/order-items';
import { ORDER_STATUS_LABELS } from '@/lib/order-status';
import type { OrderStatus } from '@/types';

const STATUS_COLORS: Record<OrderStatus, string> = {
  PENDING: 'bg-yellow-100 text-yellow-800',
  CONFIRMED: 'bg-blue-100 text-blue-800',
  PREPARING: 'bg-orange-100 text-orange-800',
  READY: 'bg-green-100 text-green-800',
  OUT_FOR_DELIVERY: 'bg-purple-100 text-purple-800',
  DELIVERED: 'bg-green-100 text-green-800',
  CANCELLED: 'bg-red-100 text-red-800',
};

export function OrderConfirmation() {
  const { formatIn } = useCurrency();
  const { vendor } = useVendorContext();
  const router = useRouter();
  const searchParams = useSearchParams();
  const orderId = searchParams.get('orderId');

  // Fetch order using TanStack Query
  const {
    data: order,
    isLoading,
    error,
    refetch,
  } = useOrder(orderId || undefined);

  // The order's own currency, not the store's current one.
  const money = (amount: number) => formatIn(amount, order?.currency);

  // Redirect to home if no orderId
  if (!orderId) {
    router.push('/');
    return null;
  }

  const formatDateTime = (date: string | Date) => {
    const dateObj = typeof date === 'string' ? new Date(date) : date;
    return dateObj.toLocaleDateString('en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
  };

  if (isLoading) {
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <div className="text-center">
          <div className="mb-4 h-8 w-8 animate-spin rounded-full border-4 border-gray-200 border-t-[#f2330d]"></div>
          <p className="text-gray-600">Loading order details...</p>
        </div>
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="py-12 text-center">
        <div className="mb-4 text-red-600">
          {error instanceof Error ? error.message : 'Order not found'}
        </div>
        <div className="flex justify-center gap-4">
          <Button onClick={() => refetch()} variant="outline">
            <RefreshCw className="mr-2 h-4 w-4" />
            Try Again
          </Button>
          <Button onClick={() => router.push('/')}>Return to Home</Button>
        </div>
      </div>
    );
  }

  const isDelivery = order.deliveryType === 'DELIVERY';
  // Order history links here too, long after the thank-you has gone stale.
  const isNew = order.status === 'PENDING';

  return (
    <div className="space-y-8">
      {/* Success Header */}
      <div className="text-center">
        {order.status !== 'CANCELLED' && (
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-green-100">
            <CheckCircle className="h-8 w-8 text-green-600" />
          </div>
        )}
        <h1 className="mb-2 text-3xl font-bold text-gray-900">
          {isNew ? 'Order received!' : `Order ${order.orderNumber}`}
        </h1>
        <p className="text-lg text-gray-600">
          {isNew
            ? `Thank you. ${vendor?.name ?? 'The restaurant'} has your order and will confirm it soon.`
            : `Status: ${ORDER_STATUS_LABELS[order.status]}`}
        </p>
      </div>

      {/* Order Details */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        {/* Order Information */}
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Order Details</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="font-medium">Order Number</span>
                <span className="font-mono text-lg">{order.orderNumber}</span>
              </div>

              <div className="flex items-center justify-between">
                <span className="font-medium">Status</span>
                <Badge className={STATUS_COLORS[order.status]}>
                  {ORDER_STATUS_LABELS[order.status]}
                </Badge>
              </div>

              <div className="flex items-center justify-between">
                <span className="font-medium">Order Date</span>
                <span>{formatDateTime(order.createdAt)}</span>
              </div>

              <div className="flex items-center justify-between">
                <span className="font-medium">Total Amount</span>
                <span className="text-lg font-bold">
                  {money(Number(order.total))}
                </span>
              </div>
            </CardContent>
          </Card>

          {/* Delivery/Pickup Information */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center">
                {isDelivery ? (
                  <Truck className="mr-2 h-5 w-5" />
                ) : (
                  <Store className="mr-2 h-5 w-5" />
                )}
                {isDelivery ? 'Delivery' : 'Pickup'} Information
              </CardTitle>
            </CardHeader>
            <CardContent>
              {isDelivery ? (
                <div>
                  <h4 className="mb-2 flex items-center font-medium">
                    <MapPin className="mr-1 h-4 w-4" />
                    Delivery Address
                  </h4>
                  {order.deliveryAddress ? (
                    <div className="ml-5 text-gray-700">
                      <p>{order.deliveryAddress.street}</p>
                      {order.deliveryAddress.unit && (
                        <p>Unit {order.deliveryAddress.unit}</p>
                      )}
                      <p>
                        {order.deliveryAddress.city},{' '}
                        {order.deliveryAddress.province}{' '}
                        {order.deliveryAddress.postalCode}
                      </p>
                    </div>
                  ) : (
                    <p className="ml-5 text-gray-500">Address not available</p>
                  )}
                </div>
              ) : (
                <div>
                  <h4 className="mb-2 flex items-center font-medium">
                    <Store className="mr-1 h-4 w-4" />
                    Collect from
                  </h4>
                  <p className="ml-5 text-gray-700">
                    {vendor?.name ?? 'The restaurant'}
                  </p>
                </div>
              )}

              {order.scheduledFor && (
                <div className="mt-4">
                  <h4 className="mb-2 flex items-center font-medium">
                    <Clock className="mr-1 h-4 w-4" />
                    Scheduled Time
                  </h4>
                  <p className="ml-5 text-gray-700">
                    {formatDateTime(order.scheduledFor)}
                  </p>
                </div>
              )}

              {order.estimatedDelivery && (
                <div className="mt-4">
                  <h4 className="mb-2 flex items-center font-medium">
                    <Clock className="mr-1 h-4 w-4" />
                    Estimated {isDelivery ? 'Delivery' : 'Ready'} Time
                  </h4>
                  <p className="ml-5 text-gray-700">
                    {formatDateTime(order.estimatedDelivery)}
                  </p>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Special Instructions */}
          {order.specialInstructions && (
            <Card>
              <CardHeader>
                <CardTitle>Special Instructions</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-gray-700">{order.specialInstructions}</p>
              </CardContent>
            </Card>
          )}
        </div>

        {/* Order Items & Summary */}
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Order Items</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                {order.items.map(item => (
                  <div
                    key={item.id}
                    className="flex items-start justify-between border-b pb-4 last:border-b-0"
                  >
                    <div className="flex-1">
                      <div className="mb-1 flex items-center space-x-2">
                        <Badge variant="secondary">{item.quantity}x</Badge>
                        <span className="font-medium">
                          {orderedDishName(item)}
                        </span>
                      </div>

                      {describeCustomizations(item.customizations).map(
                        choice => (
                          <p
                            key={choice}
                            className="ml-6 text-sm text-gray-600"
                          >
                            {choice}
                          </p>
                        )
                      )}

                      {item.specialInstructions && (
                        <div className="ml-6 text-sm text-gray-600">
                          <span className="font-medium">Note:</span>{' '}
                          {item.specialInstructions}
                        </div>
                      )}
                    </div>

                    <div className="text-right">
                      <p className="font-medium">
                        {money(Number(item.totalPrice))}
                      </p>
                      <p className="text-sm text-gray-500">
                        {money(Number(item.unitPrice))} each
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          {/* Order Summary */}
          <Card>
            <CardHeader>
              <CardTitle>Order Summary</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-3">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span>{money(Number(order.subtotal))}</span>
                </div>

                <div className="flex justify-between">
                  <span>Tax</span>
                  <span>{money(Number(order.tax))}</span>
                </div>

                <div className="flex justify-between">
                  <span>{isDelivery ? 'Delivery Fee' : 'Service Fee'}</span>
                  <span>{money(Number(order.deliveryFee))}</span>
                </div>

                {order.tip > 0 && (
                  <div className="flex justify-between">
                    <span>Tip</span>
                    <span>{money(Number(order.tip))}</span>
                  </div>
                )}

                <Separator />

                <div className="flex justify-between text-lg font-bold">
                  <span>Total</span>
                  <span>{money(Number(order.total))}</span>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="flex flex-col justify-center gap-4 sm:flex-row">
        <Button
          variant="outline"
          onClick={() => router.push('/orders')}
          className="flex items-center"
        >
          Track Your Order
        </Button>

        <Button
          variant="outline"
          onClick={() => window.print()}
          className="flex items-center"
        >
          <Download className="mr-2 h-4 w-4" />
          Download Receipt
        </Button>

        <Button onClick={() => router.push('/')} className="flex items-center">
          <ArrowLeft className="mr-2 h-4 w-4" />
          Return to Home
        </Button>
      </div>

      {/* The restaurant's own details, or nothing. */}
      {(vendor?.businessPhone || vendor?.businessEmail) && (
        <Card>
          <CardContent className="p-4">
            <h2 className="mb-2 font-medium text-gray-900">
              Questions about your order?
            </h2>
            <div className="space-y-1 text-sm text-gray-700">
              {vendor.businessPhone && (
                <p className="flex items-center">
                  <Phone className="mr-2 h-4 w-4" />
                  {vendor.businessPhone}
                </p>
              )}
              {vendor.businessEmail && (
                <p className="flex items-center">
                  <Mail className="mr-2 h-4 w-4" />
                  {vendor.businessEmail}
                </p>
              )}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
