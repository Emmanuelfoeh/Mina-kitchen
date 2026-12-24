import { db } from '@/lib/db';
import { isOrderable } from '@/lib/menu-status';
import {
  TAX_RATE,
  DELIVERY_FEE_CENTS,
  PICKUP_FEE_CENTS,
  MAX_LINE_QUANTITY,
} from '@/lib/pricing-rates';

/**
 * Server-side pricing authority.
 *
 * Prices are never accepted from the client. Every money path — adding to the
 * cart, syncing a guest cart on login, placing an order — resolves the price
 * from the database through this module, so a tampered request body can only
 * change *what* is ordered, never *what it costs*.
 *
 * All arithmetic is in integer cents. Money columns are Decimal(10,2), so a
 * value converts to cents exactly; working in cents removes the float drift
 * that made the old code compare totals with `Math.abs(a - b) > 0.01`.
 */

// Re-exported so server callers have a single import for everything pricing.
export {
  TAX_RATE,
  DELIVERY_FEE_CENTS,
  PICKUP_FEE_CENTS,
  MAX_LINE_QUANTITY,
} from '@/lib/pricing-rates';

export type PricingErrorCode =
  | 'UNKNOWN_ITEM'
  | 'INACTIVE_ITEM'
  | 'INVALID_QUANTITY'
  | 'UNKNOWN_CUSTOMIZATION'
  | 'FOREIGN_OPTION'
  | 'OPTION_UNAVAILABLE'
  | 'MISSING_REQUIRED'
  | 'TOO_MANY_OPTIONS'
  | 'INVALID_SELECTION';

/**
 * A client-correctable pricing failure. Callers map this to a 400 — it always
 * means the request described something the menu does not allow.
 */
export class PricingError extends Error {
  constructor(
    public readonly code: PricingErrorCode,
    message: string
  ) {
    super(message);
    this.name = 'PricingError';
  }
}

export interface CustomizationSelection {
  customizationId: string;
  optionIds?: string[];
  textValue?: string;
}

export interface PricingInputLine {
  menuItemId: string;
  quantity: number;
  customizations?: CustomizationSelection[];
}

export interface PricedLine {
  menuItemId: string;
  name: string;
  quantity: number;
  unitPriceCents: number;
  totalPriceCents: number;
  /** Selections echoed back with resolved names, safe to persist as JSON. */
  customizations: Array<{
    customizationId: string;
    customizationName: string;
    optionIds: string[];
    optionNames: string[];
    textValue?: string;
  }>;
}

export interface OrderTotals {
  subtotalCents: number;
  taxCents: number;
  deliveryFeeCents: number;
  totalCents: number;
}

/** Decimal(10,2) -> integer cents, exactly. */
export function toCents(value: unknown): number {
  return Math.round(Number(value) * 100);
}

/** Integer cents -> a number safe to hand Prisma for a Decimal(10,2) column. */
export function fromCents(cents: number): number {
  return cents / 100;
}

/**
 * Resolve every line's price from the database.
 *
 * Throws PricingError on anything the client should not have been able to
 * send: an item outside the vendor, an inactive item, an option belonging to a
 * different menu item, a sold-out option, a missing required choice, or more
 * options than the customization allows.
 */
export async function priceOrderLines({
  vendorId,
  items,
}: {
  vendorId: string;
  items: PricingInputLine[];
}): Promise<PricedLine[]> {
  if (items.length === 0) {
    return [];
  }

  const menuItemIds = Array.from(new Set(items.map(i => i.menuItemId)));

  // One query for every item on the order, with the customizations and options
  // needed to price and validate the selections.
  const menuItems = await db.menuItem.findMany({
    where: { id: { in: menuItemIds }, vendorId },
    select: {
      id: true,
      name: true,
      basePrice: true,
      status: true,
      customizations: {
        select: {
          id: true,
          name: true,
          type: true,
          required: true,
          maxSelections: true,
          options: {
            select: {
              id: true,
              name: true,
              priceModifier: true,
              isAvailable: true,
            },
          },
        },
      },
    },
  });

  const byId = new Map(menuItems.map(m => [m.id, m]));

  return items.map(line => {
    const menuItem = byId.get(line.menuItemId);

    if (!menuItem) {
      throw new PricingError(
        'UNKNOWN_ITEM',
        `Menu item ${line.menuItemId} is not on this menu`
      );
    }

    if (!isOrderable(menuItem.status)) {
      throw new PricingError(
        'INACTIVE_ITEM',
        `${menuItem.name} is not currently available`
      );
    }

    if (
      !Number.isInteger(line.quantity) ||
      line.quantity < 1 ||
      line.quantity > MAX_LINE_QUANTITY
    ) {
      throw new PricingError(
        'INVALID_QUANTITY',
        `Quantity for ${menuItem.name} must be between 1 and ${MAX_LINE_QUANTITY}`
      );
    }

    const selections = line.customizations ?? [];
    const seen = new Set<string>();
    let unitPriceCents = toCents(menuItem.basePrice);

    const resolved: PricedLine['customizations'] = selections.map(selection => {
      const customization = menuItem.customizations.find(
        c => c.id === selection.customizationId
      );

      // The selected customization must belong to *this* item. Without this
      // check a caller could reference a cheaper item's options.
      if (!customization) {
        throw new PricingError(
          'UNKNOWN_CUSTOMIZATION',
          `Customization ${selection.customizationId} does not belong to ${menuItem.name}`
        );
      }

      if (seen.has(customization.id)) {
        throw new PricingError(
          'INVALID_SELECTION',
          `${customization.name} was selected more than once`
        );
      }
      seen.add(customization.id);

      const optionIds = selection.optionIds ?? [];

      if (customization.type === 'TEXT') {
        if (optionIds.length > 0) {
          throw new PricingError(
            'INVALID_SELECTION',
            `${customization.name} does not take options`
          );
        }
        return {
          customizationId: customization.id,
          customizationName: customization.name,
          optionIds: [],
          optionNames: [],
          textValue: selection.textValue,
        };
      }

      if (customization.type === 'RADIO' && optionIds.length > 1) {
        throw new PricingError(
          'TOO_MANY_OPTIONS',
          `${customization.name} allows only one choice`
        );
      }

      if (
        customization.maxSelections != null &&
        optionIds.length > customization.maxSelections
      ) {
        throw new PricingError(
          'TOO_MANY_OPTIONS',
          `${customization.name} allows at most ${customization.maxSelections} choices`
        );
      }

      if (new Set(optionIds).size !== optionIds.length) {
        throw new PricingError(
          'INVALID_SELECTION',
          `${customization.name} has a duplicate choice`
        );
      }

      const optionNames = optionIds.map(optionId => {
        const option = customization.options.find(o => o.id === optionId);

        if (!option) {
          throw new PricingError(
            'FOREIGN_OPTION',
            `Option ${optionId} does not belong to ${customization.name}`
          );
        }

        if (!option.isAvailable) {
          throw new PricingError(
            'OPTION_UNAVAILABLE',
            `${option.name} is currently unavailable`
          );
        }

        unitPriceCents += toCents(option.priceModifier);
        return option.name;
      });

      return {
        customizationId: customization.id,
        customizationName: customization.name,
        optionIds,
        optionNames,
      };
    });

    // A required customization must actually be answered.
    for (const customization of menuItem.customizations) {
      if (!customization.required) continue;

      const answer = resolved.find(r => r.customizationId === customization.id);
      const answered =
        customization.type === 'TEXT'
          ? Boolean(answer?.textValue?.trim())
          : (answer?.optionIds.length ?? 0) > 0;

      if (!answered) {
        throw new PricingError(
          'MISSING_REQUIRED',
          `${customization.name} is required for ${menuItem.name}`
        );
      }
    }

    // A customization can only ever add to the base price, never below zero.
    if (unitPriceCents < 0) {
      unitPriceCents = 0;
    }

    return {
      menuItemId: menuItem.id,
      name: menuItem.name,
      quantity: line.quantity,
      unitPriceCents,
      totalPriceCents: unitPriceCents * line.quantity,
      customizations: resolved,
    };
  });
}

/**
 * A stable identity for a set of selections, used to decide whether adding an
 * item to the cart merges into an existing line or creates a new one. Sorting
 * makes it independent of the order the client happened to send.
 */
export function customizationKey(
  selections: Array<{
    customizationId: string;
    optionIds?: string[];
    textValue?: string;
  }> = []
): string {
  return JSON.stringify(
    selections
      .map(s => ({
        c: s.customizationId,
        o: [...(s.optionIds ?? [])].sort((a, b) => a.localeCompare(b)),
        t: s.textValue?.trim() || undefined,
      }))
      .sort((a, b) => a.c.localeCompare(b.c))
  );
}

/**
 * Derive order totals from priced lines. Pickup pays no delivery fee.
 */
export function computeTotals({
  lines,
  deliveryType,
}: {
  lines: PricedLine[];
  deliveryType: 'DELIVERY' | 'PICKUP';
}): OrderTotals {
  const subtotalCents = lines.reduce(
    (sum, line) => sum + line.totalPriceCents,
    0
  );
  const taxCents = Math.round(subtotalCents * TAX_RATE);
  const deliveryFeeCents =
    deliveryType === 'PICKUP' ? PICKUP_FEE_CENTS : DELIVERY_FEE_CENTS;

  return {
    subtotalCents,
    taxCents,
    deliveryFeeCents,
    totalCents: subtotalCents + taxCents + deliveryFeeCents,
  };
}
