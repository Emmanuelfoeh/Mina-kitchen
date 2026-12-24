/**
 * @jest-environment node
 */
import fc from 'fast-check';

import {
  priceOrderLines,
  computeTotals,
  customizationKey,
  PricingError,
  toCents,
  fromCents,
  TAX_RATE,
  DELIVERY_FEE_CENTS,
  MAX_LINE_QUANTITY,
} from '../pricing';

// priceOrderLines reads exactly one table. Stubbing findMany keeps these tests
// fast and hermetic; the route tests in PR 3 cover the real query.
jest.mock('@/lib/db', () => ({
  db: { menuItem: { findMany: jest.fn() } },
}));

import { db } from '@/lib/db';

const findMany = db.menuItem.findMany as jest.Mock;

const VENDOR = 'vendor_1';

/** Jollof: $18.00 base, a required RADIO, and an optional CHECKBOX (max 2). */
function jollof(overrides: Record<string, unknown> = {}) {
  return {
    id: 'item_jollof',
    name: 'Smokey Jollof Rice',
    basePrice: 18,
    status: 'ACTIVE',
    customizations: [
      {
        id: 'cus_pepper',
        name: 'Pepper Level',
        type: 'RADIO',
        required: true,
        maxSelections: null,
        options: [
          { id: 'opt_low', name: 'Low', priceModifier: 0, isAvailable: true },
          { id: 'opt_hot', name: 'Hot', priceModifier: 1.5, isAvailable: true },
          {
            id: 'opt_gone',
            name: 'Sold Out',
            priceModifier: 0,
            isAvailable: false,
          },
        ],
      },
      {
        id: 'cus_meat',
        name: 'Extra Meat',
        type: 'CHECKBOX',
        required: false,
        maxSelections: 2,
        options: [
          {
            id: 'opt_chicken',
            name: 'Extra Chicken',
            priceModifier: 5,
            isAvailable: true,
          },
          {
            id: 'opt_beef',
            name: 'Extra Beef',
            priceModifier: 6,
            isAvailable: true,
          },
          {
            id: 'opt_goat',
            name: 'Extra Goat',
            priceModifier: 7,
            isAvailable: true,
          },
        ],
      },
    ],
    ...overrides,
  };
}

/** A second item whose options must never be usable on the first. */
function plantain() {
  return {
    id: 'item_plantain',
    name: 'Sweet Fried Plantain',
    basePrice: 6.5,
    status: 'ACTIVE',
    customizations: [
      {
        id: 'cus_portion',
        name: 'Portion',
        type: 'RADIO',
        required: false,
        maxSelections: null,
        options: [
          {
            id: 'opt_large',
            name: 'Large',
            priceModifier: 2,
            isAvailable: true,
          },
        ],
      },
    ],
  };
}

const REQUIRED = [{ customizationId: 'cus_pepper', optionIds: ['opt_low'] }];

beforeEach(() => {
  findMany.mockReset();
  findMany.mockResolvedValue([jollof(), plantain()]);
});

async function price(line: Record<string, unknown>) {
  const [result] = await priceOrderLines({
    vendorId: VENDOR,
    items: [{ menuItemId: 'item_jollof', quantity: 1, ...line } as never],
  });
  return result;
}

async function expectReject(line: Record<string, unknown>, code: string) {
  await expect(price(line)).rejects.toMatchObject({
    name: 'PricingError',
    code,
  });
}

describe('cents conversion', () => {
  it('round-trips two-decimal money exactly', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 10_000_00 }), cents => {
        expect(toCents(fromCents(cents))).toBe(cents);
      })
    );
  });

  it('does not accumulate float error the way dollar arithmetic did', () => {
    // 0.1 + 0.2 !== 0.3 in floats; in cents it is exact.
    expect(toCents(0.1) + toCents(0.2)).toBe(toCents(0.3));
  });
});

describe('priceOrderLines — pricing', () => {
  it('prices the base item when no options add cost', async () => {
    const line = await price({ customizations: REQUIRED });
    expect(line.unitPriceCents).toBe(1800);
    expect(line.totalPriceCents).toBe(1800);
  });

  it('adds each selected option modifier', async () => {
    const line = await price({
      customizations: [
        { customizationId: 'cus_pepper', optionIds: ['opt_hot'] }, // +1.50
        {
          customizationId: 'cus_meat',
          optionIds: ['opt_chicken', 'opt_beef'], // +5.00 +6.00
        },
      ],
    });
    expect(line.unitPriceCents).toBe(1800 + 150 + 500 + 600);
  });

  it('multiplies by quantity', async () => {
    const line = await price({ quantity: 3, customizations: REQUIRED });
    expect(line.totalPriceCents).toBe(1800 * 3);
  });

  it('resolves display names from the database, not the request', async () => {
    const line = await price({
      customizations: [
        {
          customizationId: 'cus_pepper',
          optionIds: ['opt_hot'],
          // A client could send anything here; it must not survive.
          customizationName: 'FREE STUFF',
          optionNames: ['LOL'],
        },
      ],
    });
    expect(line.customizations[0]).toMatchObject({
      customizationName: 'Pepper Level',
      optionNames: ['Hot'],
    });
  });

  it('issues one query regardless of line count', async () => {
    await priceOrderLines({
      vendorId: VENDOR,
      items: [
        { menuItemId: 'item_jollof', quantity: 1, customizations: REQUIRED },
        { menuItemId: 'item_plantain', quantity: 2 },
        { menuItemId: 'item_jollof', quantity: 1, customizations: REQUIRED },
      ],
    });
    expect(findMany).toHaveBeenCalledTimes(1);
  });

  it('scopes the query to the vendor', async () => {
    await price({ customizations: REQUIRED });
    expect(findMany.mock.calls[0][0].where).toMatchObject({
      vendorId: VENDOR,
    });
  });
});

describe('priceOrderLines — rejects what the menu does not allow', () => {
  it('rejects an item outside the vendor', async () => {
    findMany.mockResolvedValue([]);
    await expectReject({ customizations: REQUIRED }, 'UNKNOWN_ITEM');
  });

  it.each(['INACTIVE', 'SOLD_OUT'])(
    'rejects a dish that is %s',
    async status => {
      findMany.mockResolvedValue([jollof({ status })]);
      await expectReject({ customizations: REQUIRED }, 'INACTIVE_ITEM');
    }
  );

  it('rejects an option belonging to a different menu item', async () => {
    // opt_large is real, but it belongs to the plantain — the exact hole the
    // old per-item lookup left open by silently ignoring unmatched options.
    await expectReject(
      {
        customizations: [
          ...REQUIRED,
          { customizationId: 'cus_portion', optionIds: ['opt_large'] },
        ],
      },
      'UNKNOWN_CUSTOMIZATION'
    );
  });

  it('rejects an option id that belongs to another customization', async () => {
    await expectReject(
      {
        customizations: [
          { customizationId: 'cus_pepper', optionIds: ['opt_chicken'] },
        ],
      },
      'FOREIGN_OPTION'
    );
  });

  it('rejects a sold-out option', async () => {
    await expectReject(
      {
        customizations: [
          { customizationId: 'cus_pepper', optionIds: ['opt_gone'] },
        ],
      },
      'OPTION_UNAVAILABLE'
    );
  });

  it('rejects a missing required customization', async () => {
    await expectReject({ customizations: [] }, 'MISSING_REQUIRED');
  });

  it('rejects more than one choice on a RADIO', async () => {
    await expectReject(
      {
        customizations: [
          { customizationId: 'cus_pepper', optionIds: ['opt_low', 'opt_hot'] },
        ],
      },
      'TOO_MANY_OPTIONS'
    );
  });

  it('rejects exceeding maxSelections', async () => {
    await expectReject(
      {
        customizations: [
          ...REQUIRED,
          {
            customizationId: 'cus_meat',
            optionIds: ['opt_chicken', 'opt_beef', 'opt_goat'], // max is 2
          },
        ],
      },
      'TOO_MANY_OPTIONS'
    );
  });

  it('rejects a duplicated option, which would otherwise double-charge', async () => {
    await expectReject(
      {
        customizations: [
          ...REQUIRED,
          {
            customizationId: 'cus_meat',
            optionIds: ['opt_chicken', 'opt_chicken'],
          },
        ],
      },
      'INVALID_SELECTION'
    );
  });

  it('rejects the same customization answered twice', async () => {
    await expectReject(
      { customizations: [...REQUIRED, ...REQUIRED] },
      'INVALID_SELECTION'
    );
  });

  it.each([0, -1, 1.5, MAX_LINE_QUANTITY + 1])(
    'rejects quantity %p',
    async quantity => {
      await expectReject(
        { quantity, customizations: REQUIRED },
        'INVALID_QUANTITY'
      );
    }
  );

  it('is a PricingError, so routes can map it to a 400', async () => {
    await expect(price({ customizations: [] })).rejects.toBeInstanceOf(
      PricingError
    );
  });
});

describe('priceOrderLines — the property that matters', () => {
  it('never prices a line below the item base price', async () => {
    // Whatever a client sends, the resolved price is at least base x quantity.
    // This is the invariant the old order route failed to hold.
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: MAX_LINE_QUANTITY }),
        fc.array(fc.constantFrom('opt_chicken', 'opt_beef', 'opt_goat'), {
          maxLength: 2,
        }),
        async (quantity, meats) => {
          findMany.mockResolvedValue([jollof(), plantain()]);
          const line = await price({
            quantity,
            customizations: [
              ...REQUIRED,
              ...(meats.length
                ? [
                    {
                      customizationId: 'cus_meat',
                      optionIds: Array.from(new Set(meats)),
                    },
                  ]
                : []),
            ],
          });
          expect(line.totalPriceCents).toBeGreaterThanOrEqual(1800 * quantity);
          expect(Number.isInteger(line.totalPriceCents)).toBe(true);
        }
      ),
      { numRuns: 40 }
    );
  });
});

describe('computeTotals', () => {
  const lines = [{ totalPriceCents: 1800 }, { totalPriceCents: 1300 }] as never;

  it('applies tax to the subtotal and adds the delivery fee', () => {
    const t = computeTotals({ lines, deliveryType: 'DELIVERY' });
    expect(t.subtotalCents).toBe(3100);
    expect(t.taxCents).toBe(Math.round(3100 * TAX_RATE)); // 403
    expect(t.deliveryFeeCents).toBe(DELIVERY_FEE_CENTS);
    expect(t.totalCents).toBe(3100 + 403 + DELIVERY_FEE_CENTS);
  });

  it('charges no delivery fee for pickup', () => {
    const t = computeTotals({ lines, deliveryType: 'PICKUP' });
    expect(t.deliveryFeeCents).toBe(0);
    expect(t.totalCents).toBe(t.subtotalCents + t.taxCents);
  });

  it('keeps every total a whole number of cents', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 1, max: 500_00 }), { maxLength: 20 }),
        amounts => {
          const t = computeTotals({
            lines: amounts.map(c => ({ totalPriceCents: c })) as never,
            deliveryType: 'DELIVERY',
          });
          expect(Number.isInteger(t.taxCents)).toBe(true);
          expect(Number.isInteger(t.totalCents)).toBe(true);
          expect(t.totalCents).toBe(
            t.subtotalCents + t.taxCents + t.deliveryFeeCents
          );
        }
      )
    );
  });

  it('handles an empty cart without producing NaN', () => {
    const t = computeTotals({ lines: [], deliveryType: 'PICKUP' });
    expect(t).toMatchObject({ subtotalCents: 0, taxCents: 0, totalCents: 0 });
  });
});

describe('customizationKey', () => {
  it('is independent of the order selections arrive in', () => {
    const a = customizationKey([
      { customizationId: 'b', optionIds: ['2', '1'] },
      { customizationId: 'a', optionIds: ['x'] },
    ]);
    const b = customizationKey([
      { customizationId: 'a', optionIds: ['x'] },
      { customizationId: 'b', optionIds: ['1', '2'] },
    ]);
    expect(a).toBe(b);
  });

  it('distinguishes genuinely different selections', () => {
    expect(
      customizationKey([{ customizationId: 'a', optionIds: ['x'] }])
    ).not.toBe(customizationKey([{ customizationId: 'a', optionIds: ['y'] }]));
  });

  it('treats no selections and an empty list alike', () => {
    expect(customizationKey()).toBe(customizationKey([]));
  });
});
