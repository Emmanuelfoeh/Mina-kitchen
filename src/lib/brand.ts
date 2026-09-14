/**
 * The vendor's colour, and everything derived from it.
 *
 * Until now a vendor's `primaryColor` reached the page through a `useEffect`
 * in `VendorProvider` that set `--vendor-primary` on the document — and
 * nothing read it. Not one CSS class, not one component. Every storefront on
 * the platform painted the same hardcoded `#f2330d`, and the colour a vendor
 * picked on /admin/settings was stored, validated, echoed back in the form,
 * and then ignored by the product it was supposed to brand.
 *
 * This module is the one place that turns a hex into the token set the UI
 * actually uses. It is deliberately **pure** — no database, no `next/*`, no
 * React — for the same reason `plans.ts` is: the server renders these values
 * into the first byte of HTML and the client reads the same ones back, so a
 * single implementation is what stops them from disagreeing.
 *
 * Three decisions worth knowing:
 *
 *  - **One vendor colour drives the UI, not three.** `Vendor` also carries
 *    `secondaryColor` and `accentColor`; both are exposed as variables so
 *    nothing is lost, but the system spends only `--brand`. Three competing
 *    accents is how the codebase ended up with four colour systems.
 *  - **Text colour is computed, never chosen.** `brandInk` measures contrast
 *    both ways and returns the better one, so a pale brand gets dark text and
 *    a deep one gets white without anybody remembering to check.
 *  - **Every value is sanitised on the way out.** These strings are
 *    interpolated into a `style` attribute. A stored value of
 *    `red; background: url(evil)` would otherwise become a second CSS
 *    declaration, so anything that is not a plain hex colour is refused and
 *    the platform default is used instead.
 */

/** The canonical hex-colour shape. Shared with the API schemas that store one. */
export const HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

/**
 * The colour a vendor has when they have not picked one.
 *
 * Matches `Vendor.primaryColor`'s schema default, so a vendor created by the
 * database and a vendor rendered by this module agree about what they look
 * like.
 */
export const DEFAULT_BRAND = '#FF6B35';

/** Near-black, the ink end of the neutral ramp. Matches `--n-900` in CSS. */
const INK = '#1c1917';

export function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX_COLOR.test(value.trim());
}

/**
 * Accept a stored colour, or fall back.
 *
 * The fallback is not defensive decoration: `primaryColor` is a plain string
 * column, rows predate the validation on the write path, and a seed or a
 * direct SQL fix can put anything there.
 */
export function safeHex(value: unknown, fallback = DEFAULT_BRAND): string {
  return isHexColor(value) ? value.trim().toLowerCase() : fallback;
}

/** `#abc` and `#aabbcc` to `[r, g, b]`, each 0–255. */
function channels(hex: string): [number, number, number] {
  const raw = safeHex(hex).slice(1);
  const full =
    raw.length === 3
      ? raw
          .split('')
          .map(c => c + c)
          .join('')
      : raw;

  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

function toHex(r: number, g: number, b: number): string {
  const clamp = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, '0');

  return `#${clamp(r)}${clamp(g)}${clamp(b)}`;
}

/** WCAG relative luminance. */
function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map(value => {
    const channel = value / 255;
    return channel <= 0.03928
      ? channel / 12.92
      : Math.pow((channel + 0.055) / 1.055, 2.4);
  });

  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two colours, 1–21. */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  const [lighter, darker] = la > lb ? [la, lb] : [lb, la];

  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * The text colour to put on top of `hex`.
 *
 * Measured rather than guessed. A lightness threshold gets this wrong in the
 * middle of the range exactly where restaurants like to sit: white on
 * `#FF6B35` — the platform's own default orange — is 2.8:1 and fails at any
 * size, while near-black on it is 6.0:1 and passes comfortably.
 */
export function brandInk(hex: string): string {
  return contrastRatio(hex, INK) >= contrastRatio(hex, '#ffffff')
    ? INK
    : '#ffffff';
}

/** The brand at `alpha` opacity, for tinted surfaces and focus rings. */
export function brandTint(hex: string, alpha: number): string {
  const [r, g, b] = channels(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * A perceptibly different brand for hover.
 *
 * Darkens, except when the brand is already so dark that darkening would do
 * nothing visible — a near-black brand lightens instead.
 */
export function brandShade(hex: string, amount = 0.12): string {
  const [r, g, b] = channels(hex);
  const towardsWhite = luminance(hex) < 0.12;
  const target = towardsWhite ? 255 : 0;

  return toHex(
    r + (target - r) * amount,
    g + (target - g) * amount,
    b + (target - b) * amount
  );
}

/** What the CSS variables are named. Exported so tests can assert on them. */
export interface BrandTokens {
  '--brand': string;
  '--brand-ink': string;
  '--brand-hover': string;
  '--brand-subtle': string;
  '--brand-muted': string;
  '--brand-border': string;
  '--brand-ring': string;
  '--brand-secondary': string;
  '--brand-accent': string;
}

/**
 * The full token set for one vendor.
 *
 * `null` — no vendor resolved for this host — yields the platform default, so
 * a page still renders a coherent set rather than unset variables.
 */
export function brandTokens(
  vendor: {
    primaryColor?: string | null;
    secondaryColor?: string | null;
    accentColor?: string | null;
  } | null
): BrandTokens {
  const brand = safeHex(vendor?.primaryColor);

  return {
    '--brand': brand,
    '--brand-ink': brandInk(brand),
    '--brand-hover': brandShade(brand),
    '--brand-subtle': brandTint(brand, 0.1),
    '--brand-muted': brandTint(brand, 0.16),
    '--brand-border': brandTint(brand, 0.28),
    '--brand-ring': brandTint(brand, 0.4),
    // Carried so a vendor's other two colours are reachable, but nothing in
    // the design system spends them. See the note at the top of this file.
    '--brand-secondary': safeHex(vendor?.secondaryColor, '#004E89'),
    '--brand-accent': safeHex(vendor?.accentColor, '#F7931E'),
  };
}

/**
 * The same tokens as a React `style` prop.
 *
 * Rendered onto `<html>` by the root layout, which is what puts the vendor's
 * colour in the first byte of HTML instead of a repaint after a fetch.
 */
export function brandStyle(
  vendor: Parameters<typeof brandTokens>[0]
): React.CSSProperties {
  return brandTokens(vendor) as unknown as React.CSSProperties;
}
