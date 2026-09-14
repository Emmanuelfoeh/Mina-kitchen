// Utility functions for the food ordering platform

import {
  TAX_RATE,
  DELIVERY_FEE_CENTS,
  PICKUP_FEE_CENTS,
} from '@/lib/pricing-rates';

/**
 * Format currency values
 */
/**
 * Removed on purpose — see `src/lib/money.ts`.
 *
 * This was `new Intl.NumberFormat('en-CA', { currency: 'CAD' })`, the only
 * money formatter in the app, called from thirteen files. On a platform that
 * bills through Paystack it printed Canadian dollars on Nigerian and Ghanaian
 * menus. Its replacement takes the currency from `Vendor.currency`:
 * `formatMoney(amount, currency)` on the server, `useCurrency().format(amount)`
 * in a client component.
 */

/**
 * Format date for display
 */
export const formatDate = (date: Date): string => {
  return new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(date);
};

/**
 * Format time for display
 */
export const formatTime = (date: Date): string => {
  return new Intl.DateTimeFormat('en-CA', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
};

/**
 * Generate unique ID
 */
export const generateId = (): string => {
  return Math.random().toString(36).substring(2) + Date.now().toString(36);
};

/**
 * Calculate tax amount. Mirrors the server's rate so the cart never displays a
 * total the server won't charge — see `@/lib/pricing-rates`.
 */
export const calculateTax = (subtotal: number): number => {
  return subtotal * TAX_RATE;
};

/**
 * Calculate the delivery fee. Pickup is free; delivery is a flat fee.
 *
 * The server is authoritative (`computeTotals` in `@/lib/pricing`); this exists
 * so the cart can show the figure before an order is placed.
 */
export const calculateDeliveryFee = (
  deliveryType: 'DELIVERY' | 'PICKUP' = 'DELIVERY'
): number => {
  return (
    (deliveryType === 'PICKUP' ? PICKUP_FEE_CENTS : DELIVERY_FEE_CENTS) / 100
  );
};

/**
 * Validate email format
 */
export const isValidEmail = (email: string): boolean => {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
};

/**
 * Validate phone number (Canadian format)
 */
export const isValidPhone = (phone: string): boolean => {
  const phoneRegex =
    /^(\+1|1)?[-.\s]?\(?([0-9]{3})\)?[-.\s]?([0-9]{3})[-.\s]?([0-9]{4})$/;
  return phoneRegex.test(phone);
};

/**
 * Validate postal code (Canadian format)
 */
export const isValidPostalCode = (postalCode: string): boolean => {
  const postalCodeRegex = /^[A-Za-z]\d[A-Za-z][ -]?\d[A-Za-z]\d$/;
  return postalCodeRegex.test(postalCode);
};

/**
 * Sanitize string input to prevent XSS
 */
export const sanitizeString = (input: string): string => {
  return input
    .replace(/[<>]/g, '')
    .replace(/javascript:/gi, '')
    .trim();
};

/**
 * Debounce function for search inputs
 */
export const debounce = <T extends (...args: unknown[]) => unknown>(
  func: T,
  wait: number
): ((...args: Parameters<T>) => void) => {
  let timeout: NodeJS.Timeout;
  return (...args: Parameters<T>) => {
    clearTimeout(timeout);
    timeout = setTimeout(() => func(...args), wait);
  };
};

/**
 * Calculate estimated delivery time
 */
export const calculateEstimatedDelivery = (
  orderTime: Date,
  prepTime: number = 30,
  deliveryTime: number = 20
): Date => {
  const totalMinutes = prepTime + deliveryTime;
  return new Date(orderTime.getTime() + totalMinutes * 60000);
};
