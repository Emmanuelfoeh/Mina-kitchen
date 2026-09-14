import {
  DEFAULT_CURRENCY,
  currencySymbol,
  formatMoney,
  isSupportedCurrency,
  safeCurrency,
} from '@/lib/money';

/** Strip the separators a runtime's locale data may or may not insert. */
const digits = (value: string) => value.replace(/[^\d.]/g, '');

describe('safeCurrency', () => {
  it('accepts supported codes', () => {
    expect(safeCurrency('NGN')).toBe('NGN');
    expect(safeCurrency('GHS')).toBe('GHS');
  });

  it.each([['ngn'], ['XYZ'], [''], [null], [undefined], [42], [{}]])(
    'falls back for %p',
    value => {
      expect(safeCurrency(value)).toBe(DEFAULT_CURRENCY);
      expect(isSupportedCurrency(value)).toBe(false);
    }
  );

  // The column default and the code default have to agree, or a vendor row
  // written by the database and one written by the app disagree about what
  // their own prices mean.
  it('defaults to CAD, matching the schema default', () => {
    expect(DEFAULT_CURRENCY).toBe('CAD');
  });
});

describe('formatMoney', () => {
  // The bug this replaces: one formatter pinned to en-CA/CAD, so a Lagos
  // restaurant's prices rendered as Canadian dollars.
  it('renders the same amount differently per currency', () => {
    const naira = formatMoney(4500, 'NGN');
    const cedi = formatMoney(4500, 'GHS');
    const canadian = formatMoney(4500, 'CAD');

    expect(naira).not.toBe(canadian);
    expect(cedi).not.toBe(canadian);
    expect(naira).not.toBe(cedi);

    // Whatever the symbol, the number itself is unchanged.
    for (const rendered of [naira, cedi, canadian]) {
      expect(digits(rendered)).toBe('4500.00');
    }
  });

  it('falls back to the default currency rather than rendering nothing', () => {
    expect(formatMoney(10, 'NOT_A_CODE')).toBe(formatMoney(10, 'CAD'));
    expect(formatMoney(10, null)).toBe(formatMoney(10, 'CAD'));
  });

  it('survives a non-finite amount', () => {
    expect(digits(formatMoney(Number.NaN, 'NGN'))).toBe('0.00');
    expect(digits(formatMoney(Number.POSITIVE_INFINITY, 'NGN'))).toBe('0.00');
  });

  it('keeps two decimals by default', () => {
    expect(digits(formatMoney(7, 'NGN'))).toBe('7.00');
    expect(digits(formatMoney(7.5, 'NGN'))).toBe('7.50');
  });

  it('trims zero decimals only when asked, and only when whole', () => {
    expect(digits(formatMoney(4500, 'NGN', { trimZeroDecimals: true }))).toBe(
      '4500'
    );
    expect(digits(formatMoney(4500.5, 'NGN', { trimZeroDecimals: true }))).toBe(
      '4500.50'
    );
  });

  it('can render the code instead of a symbol', () => {
    expect(formatMoney(10, 'NGN', { display: 'code' })).toContain('NGN');
  });

  // Server and client run the same function; a price that changes between the
  // two renders is a price the customer has seen twice, differently.
  it('is deterministic for a given amount and currency', () => {
    expect(formatMoney(1234.56, 'GHS')).toBe(formatMoney(1234.56, 'GHS'));
  });
});

describe('currencySymbol', () => {
  it('agrees with what formatMoney renders', () => {
    for (const code of ['NGN', 'GHS', 'USD', 'CAD'] as const) {
      const symbol = currencySymbol(code);
      expect(formatMoney(1, code)).toContain(symbol);
    }
  });

  it('falls back to the default for an unknown code', () => {
    expect(currencySymbol('XYZ')).toBe(currencySymbol(DEFAULT_CURRENCY));
  });
});
