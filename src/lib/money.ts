/**
 * Formatting money on the storefront.
 *
 * There was one formatter in the app and it was pinned to Canada:
 *
 * ```ts
 * new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' })
 * ```
 *
 * On a platform that bills through Paystack — which settles in naira and
 * cedis — that put `CA$4,500.00` on a Lagos restaurant's jollof rice. Beside
 * it, a second pattern had spread through the components: `` `$${n.toFixed(2)}` ``,
 * a dollar sign typed by hand, in places with `aria-label`s that read the
 * amount out as "dollars".
 *
 * Pure — no db, no React, no `next/*` — so a Server Component rendering a menu
 * and the client component that later hydrates it produce the same string.
 * They must: a price that changes on hydration is a price the customer has
 * seen twice, differently.
 *
 * **The currency is the vendor's; the formatting convention is the reader's.**
 * `Vendor.currency` says what the number *is*; the reader's own locale decides
 * grouping and symbol placement. That is why no locale is passed — `undefined`
 * means "this browser's", and on the server it means the platform default,
 * which is the best available answer for a page that has no reader yet.
 */

/** Currencies the platform can sell in today, with their display names. */
export const SUPPORTED_CURRENCIES = {
  NGN: 'Nigerian naira',
  GHS: 'Ghanaian cedi',
  KES: 'Kenyan shilling',
  ZAR: 'South African rand',
  USD: 'US dollar',
  GBP: 'Pound sterling',
  EUR: 'Euro',
  CAD: 'Canadian dollar',
} as const;

export type SupportedCurrency = keyof typeof SUPPORTED_CURRENCIES;

/**
 * What a vendor gets when nothing says otherwise.
 *
 * Matches the column default in `schema.prisma`, and for the same reason:
 * every price already in the database was entered when the app rendered CAD,
 * so anything else would relabel real numbers.
 */
export const DEFAULT_CURRENCY: SupportedCurrency = 'CAD';

export function isSupportedCurrency(
  value: unknown
): value is SupportedCurrency {
  return (
    typeof value === 'string' &&
    Object.prototype.hasOwnProperty.call(SUPPORTED_CURRENCIES, value)
  );
}

/** Accept a stored code, or fall back. */
export function safeCurrency(value: unknown): SupportedCurrency {
  return isSupportedCurrency(value) ? value : DEFAULT_CURRENCY;
}

export interface FormatMoneyOptions {
  /**
   * Drop the decimal part when the amount is whole.
   *
   * Off by default. On for currencies where minor units are not used in
   * practice — nobody prices jollof at ₦4,500.00 — decided by the caller
   * rather than guessed here.
   */
  trimZeroDecimals?: boolean;
  /**
   * `'narrowSymbol'` (default) prefers ₦ over NGN where the runtime knows the
   * symbol. Falls back to the code on runtimes that do not.
   */
  display?: 'narrowSymbol' | 'symbol' | 'code' | 'name';
}

/**
 * Format an amount in a vendor's currency.
 *
 * `amount` is in **major units** — a `Decimal(10,2)` column read out as a
 * number. This is the storefront path. Billing amounts are integers in minor
 * units and are formatted by the billing panel, which knows that.
 */
export function formatMoney(
  amount: number,
  currency: string | null | undefined,
  options: FormatMoneyOptions = {}
): string {
  const code = safeCurrency(currency);
  const value = Number.isFinite(amount) ? amount : 0;

  const wholeNumber = Number.isInteger(value);
  const fractionDigits = options.trimZeroDecimals && wholeNumber ? 0 : 2;

  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: code,
      currencyDisplay: options.display ?? 'narrowSymbol',
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
    }).format(value);
  } catch {
    // `narrowSymbol` is unsupported on some older runtimes, and an unknown
    // code throws. Neither is a reason to render nothing where a price goes.
    return `${code} ${value.toFixed(fractionDigits)}`;
  }
}

/**
 * The bare symbol, for places too tight for a formatted amount — a column
 * header, an input adornment.
 *
 * Derived from the formatter rather than a lookup table, so it cannot drift
 * from what the prices beside it render as.
 */
export function currencySymbol(currency: string | null | undefined): string {
  const code = safeCurrency(currency);

  try {
    const parts = new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: code,
      currencyDisplay: 'narrowSymbol',
    }).formatToParts(0);

    return parts.find(part => part.type === 'currency')?.value ?? code;
  } catch {
    return code;
  }
}
