'use client';

import { useCallback } from 'react';

import { useVendorContext } from '@/components/vendor/vendor-provider';
import {
  currencySymbol,
  formatMoney,
  safeCurrency,
  type FormatMoneyOptions,
} from '@/lib/money';

/**
 * Prices, in the currency of the store being served.
 *
 * The client half of `src/lib/money.ts`. It exists so a component never has to
 * reach for the vendor itself just to render an amount — reaching was the
 * habit that produced `` `$${price.toFixed(2)}` `` in a dozen files.
 *
 * The currency is seeded into the vendor context server-side, so the first
 * paint already has it: no component renders a price in one currency and then
 * swaps it for another when a fetch lands.
 */
export function useCurrency() {
  const { vendor } = useVendorContext();
  const currency = safeCurrency(vendor?.currency);

  const format = useCallback(
    (amount: number, options?: FormatMoneyOptions) =>
      formatMoney(amount, currency, options),
    [currency]
  );

  /**
   * Format in a currency other than the store's current one.
   *
   * For historical records — an `Order` carries the currency it was placed
   * in, and a past receipt must keep rendering in it even after the vendor
   * switches. Falls back to the store's currency when the record predates the
   * column.
   */
  const formatIn = useCallback(
    (
      amount: number,
      recordCurrency: string | null | undefined,
      options?: FormatMoneyOptions
    ) => formatMoney(amount, recordCurrency ?? currency, options),
    [currency]
  );

  return {
    /** ISO 4217, already validated. */
    currency,
    /** `format(4500)` → `₦4,500.00` for a Nigerian store. */
    format,
    /** `formatIn(4500, order.currency)` — for records that carry their own. */
    formatIn,
    /** The bare symbol, for input adornments and tight column headers. */
    symbol: currencySymbol(currency),
  };
}
