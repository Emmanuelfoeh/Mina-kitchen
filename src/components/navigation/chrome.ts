import { isPlatformPath } from '@/lib/platform-host';

/**
 * Whether this path gets the storefront's chrome — nav, footer, cart.
 *
 * One predicate, because there were three copies of the rule and all three
 * checked only for `/admin`. The platform console was added later on its own
 * host, and nobody updated them: `/platform` rendered the diner-facing navbar
 * ("Home · Menu · Packages · About · Contact"), the marketing footer with the
 * restaurant's opening hours, and a shopping cart sidebar — on top of the
 * page an operator uses to suspend that restaurant.
 *
 * A fourth surface will be added eventually. It should have to change one
 * line, here.
 */
export function hasStorefrontChrome(
  pathname: string | null,
  options: { marketing?: boolean } = {}
): boolean {
  // The platform's marketing host serves no restaurant, so it gets none of a
  // restaurant's chrome — no menu nav, no opening hours in the footer, and
  // emphatically no shopping cart. Host-based rather than path-based, because
  // the pitch is served at `/`, which is a storefront path everywhere else.
  if (options.marketing) return false;

  // Before hydration resolves a path, the storefront is the safe assumption:
  // it is what the overwhelming majority of routes are.
  if (!pathname) return true;

  // The vendor admin has its own shell.
  if (pathname === '/admin' || pathname.startsWith('/admin/')) return false;

  // The platform plane belongs to the operator and to no vendor.
  if (isPlatformPath(pathname)) return false;

  return true;
}
