'use client';

import { useCartSafe } from './cart-provider';

import { calculateTax, calculateDeliveryFee } from '@/utils';
import { useCurrency } from '@/hooks/use-currency';

interface PriceBreakdownProps {
  showTitle?: boolean;
  showEstimatedTime?: boolean;
  className?: string;
}

export function PriceBreakdown({
  showTitle = true,
  showEstimatedTime = true,
  className = '',
}: PriceBreakdownProps) {
  const { format } = useCurrency();
  const { items } = useCartSafe();

  // Calculate values directly from items to ensure reactivity
  const totalItems = items.reduce((total, item) => total + item.quantity, 0);
  const subtotal = items.reduce((total, item) => total + item.totalPrice, 0);
  const tax = calculateTax(subtotal);
  const deliveryFee = calculateDeliveryFee();
  const total = subtotal + tax + deliveryFee;

  if (totalItems === 0) {
    return null;
  }

  return (
    <div className={`space-y-3 ${className}`}>
      {showTitle && <h3 className="text-sm font-medium">Order Summary</h3>}

      <div className="space-y-2">
        <div className="flex justify-between text-sm">
          <span>
            Subtotal ({totalItems} {totalItems === 1 ? 'item' : 'items'})
          </span>
          <span>{format(subtotal)}</span>
        </div>

        <div className="flex justify-between text-sm">
          <span>Tax (HST 13%)</span>
          <span>{format(tax)}</span>
        </div>

        <div className="flex justify-between text-sm">
          <span>Delivery Fee</span>
          <span>{format(deliveryFee)}</span>
        </div>
      </div>

      <div className="border-t pt-2">
        <div className="flex justify-between text-lg font-semibold">
          <span>Total</span>
          <span>{format(total)}</span>
        </div>

        {showEstimatedTime && (
          <p className="mt-1 text-xs text-gray-500">
            Estimated delivery time: 45-60 minutes
          </p>
        )}
      </div>
    </div>
  );
}

// Utility component for displaying individual price line items
interface PriceLineProps {
  label: string;
  amount: number;
  className?: string;
}

export function PriceLine({ label, amount, className = '' }: PriceLineProps) {
  const { format } = useCurrency();
  return (
    <div className={`flex justify-between text-sm ${className}`}>
      <span>{label}</span>
      <span>{format(amount)}</span>
    </div>
  );
}

// Component for displaying savings or discounts
interface SavingsLineProps {
  label: string;
  amount: number;
  className?: string;
}

export function SavingsLine({
  label,
  amount,
  className = '',
}: SavingsLineProps) {
  const { format } = useCurrency();
  return (
    <div className={`flex justify-between text-sm text-green-600 ${className}`}>
      <span>{label}</span>
      <span>-{format(amount)}</span>
    </div>
  );
}
