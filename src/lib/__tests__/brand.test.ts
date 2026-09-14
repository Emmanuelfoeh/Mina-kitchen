import {
  DEFAULT_BRAND,
  brandInk,
  brandShade,
  brandTint,
  brandTokens,
  contrastRatio,
  isHexColor,
  safeHex,
} from '@/lib/brand';

describe('safeHex', () => {
  it('accepts both hex shapes and normalises case', () => {
    expect(safeHex('#AABBCC')).toBe('#aabbcc');
    expect(safeHex('#abc')).toBe('#abc');
    expect(safeHex('  #FF6B35  ')).toBe('#ff6b35');
  });

  it.each([
    ['a CSS injection payload', 'red; background: url(evil)'],
    ['a bare colour keyword', 'red'],
    ['a url()', 'url(https://example.com/x.png)'],
    ['an expression', 'var(--brand); position: fixed'],
    ['four digits', '#abcd'],
    ['no hash', 'aabbcc'],
    ['empty', ''],
    ['a number', 123],
    ['null', null],
    ['undefined', undefined],
  ])('refuses %s and falls back', (_label, value) => {
    expect(safeHex(value)).toBe(DEFAULT_BRAND);
    expect(isHexColor(value)).toBe(false);
  });

  // These strings end up inside a `style` attribute on <html>. A value that
  // survived would not merely look wrong — it would be a second CSS
  // declaration written by whoever last edited the vendor record.
  it('never lets a refused value reach the rendered tokens', () => {
    const tokens = brandTokens({
      primaryColor: '#fff; background-image: url(//evil.example)',
      secondaryColor: null,
      accentColor: null,
    });

    for (const value of Object.values(tokens)) {
      expect(value).not.toMatch(/url\(|;|expression/i);
    }
  });
});

describe('brandInk', () => {
  // The concrete bug a lightness threshold produces. The platform's own
  // default orange sits just under the usual 0.4–0.5 cutoff, so a threshold
  // picks white — which measures 2.8:1 and fails at every text size.
  it('picks dark ink on the platform default orange', () => {
    expect(brandInk(DEFAULT_BRAND)).toBe('#1c1917');
    expect(contrastRatio(DEFAULT_BRAND, '#ffffff')).toBeLessThan(3);
    expect(
      contrastRatio(DEFAULT_BRAND, brandInk(DEFAULT_BRAND))
    ).toBeGreaterThan(4.5);
  });

  it('picks white on a deep brand', () => {
    expect(brandInk('#1f7a5c')).toBe('#ffffff');
    expect(brandInk('#004e89')).toBe('#ffffff');
  });

  it.each([
    '#ff6b35',
    '#e1552b',
    '#1f7a5c',
    '#6b4bc4',
    '#0f62c4',
    '#fbbf24',
    '#111111',
    '#fefefe',
    '#808080',
  ])('returns whichever of ink/white contrasts better on %s', hex => {
    const chosen = brandInk(hex);
    const rejected = chosen === '#ffffff' ? '#1c1917' : '#ffffff';

    expect(contrastRatio(hex, chosen)).toBeGreaterThanOrEqual(
      contrastRatio(hex, rejected)
    );
    // The worst case for "best of two fixed inks" is ~4.1:1, at the luminance
    // where both are equally bad. Nothing may fall below that.
    expect(contrastRatio(hex, chosen)).toBeGreaterThan(4);
  });
});

describe('brandShade', () => {
  it('darkens an ordinary brand', () => {
    expect(brandShade('#ff6b35')).not.toBe('#ff6b35');
    expect(contrastRatio('#ff6b35', '#ffffff')).toBeLessThan(
      contrastRatio(brandShade('#ff6b35'), '#ffffff')
    );
  });

  // Darkening a near-black brand produces a hover state nobody can see.
  it('lightens instead when the brand is already near-black', () => {
    const hovered = brandShade('#0a0a0a');
    expect(contrastRatio(hovered, '#ffffff')).toBeLessThan(
      contrastRatio('#0a0a0a', '#ffffff')
    );
  });
});

describe('brandTint', () => {
  it('emits rgba with the requested alpha', () => {
    expect(brandTint('#ff6b35', 0.1)).toBe('rgba(255, 107, 53, 0.1)');
  });

  it('expands the three-digit shape', () => {
    expect(brandTint('#f63', 0.5)).toBe('rgba(255, 102, 51, 0.5)');
  });
});

describe('brandTokens', () => {
  it('falls back to the platform default when no vendor resolves', () => {
    const tokens = brandTokens(null);

    expect(tokens['--brand']).toBe(DEFAULT_BRAND);
    expect(tokens['--brand-ink']).toBe(brandInk(DEFAULT_BRAND));
  });

  it('derives every token from the one stored colour', () => {
    const tokens = brandTokens({
      primaryColor: '#1F7A5C',
      secondaryColor: '#004E89',
      accentColor: '#F7931E',
    });

    expect(tokens['--brand']).toBe('#1f7a5c');
    expect(tokens['--brand-ink']).toBe('#ffffff');
    expect(tokens['--brand-subtle']).toBe('rgba(31, 122, 92, 0.1)');
    expect(tokens['--brand-border']).toBe('rgba(31, 122, 92, 0.28)');
  });

  // Two vendors with different colours must produce different token sets —
  // the property the old `--vendor-primary` injection technically satisfied
  // and which still changed nothing on screen, because no stylesheet read it.
  it('produces a distinct set per vendor', () => {
    const a = brandTokens({ primaryColor: '#e1552b' });
    const b = brandTokens({ primaryColor: '#6b4bc4' });

    expect(a['--brand']).not.toBe(b['--brand']);
    expect(a['--brand-subtle']).not.toBe(b['--brand-subtle']);
    expect(a['--brand-hover']).not.toBe(b['--brand-hover']);
  });
});
