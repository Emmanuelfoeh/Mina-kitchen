/**
 * Which plane a request is on.
 *
 * The platform operator and the vendors were sharing `/admin`, and most of the
 * confusion in that area came from exactly that: two audiences, two
 * authorization rules, one URL space. This module is the boundary.
 *
 * Deliberately free of any database or `next/*` import — middleware runs on the
 * Edge and calls this on every request.
 */

/**
 * The host the platform admin answers on, e.g. `admin.minakitchen.ca`.
 *
 * Configured rather than derived, so a deployment can put it wherever it likes
 * — and so a vendor cannot reach the platform plane by claiming a subdomain
 * that happens to match a pattern we guessed.
 */
export function platformHost(): string | null {
  const configured = process.env.PLATFORM_ADMIN_HOST?.trim();
  return configured ? configured.toLowerCase() : null;
}

/**
 * Whether this request arrived on the platform host.
 *
 * `admin.localhost` is accepted in development so the split can be exercised
 * without DNS. It is *not* accepted in production: there, an unset
 * `PLATFORM_ADMIN_HOST` means the platform plane is unreachable, which is the
 * safe way to be misconfigured.
 */
export function isPlatformHost(hostname: string): boolean {
  const host = hostname.split(':')[0].toLowerCase();
  if (!host) return false;

  const configured = platformHost();
  if (configured && host === configured) return true;

  if (process.env.NODE_ENV !== 'production') {
    return host === 'admin.localhost' || host === 'admin.127.0.0.1';
  }

  return false;
}

/**
 * The host the platform sells itself on, e.g. `minakitchen.ca`.
 *
 * Three planes, three hosts, and this is the third:
 *
 *  - `PLATFORM_MARKETING_HOST` — the product. `/` is the pitch.
 *  - `<vendor>.minakitchen.ca` / a custom domain — a restaurant's storefront.
 *  - `PLATFORM_ADMIN_HOST` — the operator console.
 *
 * Before this, the apex served the **flagship restaurant's storefront**, and
 * the pitch was one footer link away at `/for-restaurants`. A restaurateur who
 * heard about the platform and typed the domain landed on jollof rice and an
 * "Order now" button.
 *
 * **Unset means unchanged**, not broken: the apex keeps resolving to the
 * `default` vendor exactly as before, so an existing deployment is unaffected
 * until it opts in. Set it, and the flagship restaurant becomes an ordinary
 * vendor on its own subdomain like everyone else.
 */
export function marketingHost(): string | null {
  const configured = process.env.PLATFORM_MARKETING_HOST?.trim();
  return configured ? configured.toLowerCase() : null;
}

/**
 * Whether this request arrived on the marketing host.
 *
 * `www.localhost` is accepted in development so the split can be exercised
 * without DNS, and without taking `localhost` itself away from whoever is
 * working on a storefront.
 */
export function isMarketingHost(hostname: string): boolean {
  const host = hostname.split(':')[0].toLowerCase();
  if (!host) return false;

  const configured = marketingHost();
  if (configured && host === configured) return true;

  if (process.env.NODE_ENV !== 'production') {
    return host === 'www.localhost';
  }

  return false;
}

/**
 * Paths the marketing host serves.
 *
 * Narrow on purpose. No storefront, no vendor admin, no console: a restaurant
 * that does not exist here must not be half-reachable, and `/admin` here would
 * be a login form for a session this host can never hold — auth is
 * vendor-bound.
 *
 * `/auth/verify-email` is absent deliberately. Verification links are built
 * from the vendor's own host (see the signup route), because that is where the
 * session cookie has to land.
 */
export function marketingHostAllows(pathname: string): boolean {
  return (
    pathname === '/' ||
    pathname === '/for-restaurants' ||
    pathname === '/signup' ||
    pathname === '/contact' ||
    pathname.startsWith('/api/vendors/signup') ||
    pathname.startsWith('/api/contact') ||
    pathname.startsWith('/_next') ||
    pathname === '/favicon.ico' ||
    pathname === '/robots.txt' ||
    pathname === '/sitemap.xml'
  );
}

/** The URL space that only exists on the platform host. */
export const PLATFORM_PATH_PREFIX = '/platform';

export function isPlatformPath(pathname: string): boolean {
  return (
    pathname === PLATFORM_PATH_PREFIX ||
    pathname.startsWith(`${PLATFORM_PATH_PREFIX}/`)
  );
}

/**
 * Paths the platform host serves at all.
 *
 * Everything else — a storefront, a vendor's admin — is not merely
 * unauthorized there, it does not exist. Serving a vendor's menu from
 * `admin.` would put two planes back in one URL space by the back door.
 */
export function platformHostAllows(pathname: string): boolean {
  return (
    isPlatformPath(pathname) ||
    pathname.startsWith('/api/platform/') ||
    // Not the rest of `/api/auth/`: nobody registers or joins a restaurant here.
    ['/api/auth/login', '/api/auth/logout', '/api/auth/me'].includes(
      pathname
    ) ||
    pathname.startsWith('/_next') ||
    pathname === '/favicon.ico'
  );
}

/**
 * Whether this storefront is the platform's own, rather than a customer's.
 *
 * Used to decide where "run your restaurant on this platform" may be
 * advertised. On a vendor's subdomain — and emphatically on their own custom
 * domain — a link inviting their diners to start a competing store is somewhere
 * between tactless and a breach of what they are paying for.
 *
 * The flagship store on the apex is the platform's own shopfront, so it is the
 * one place the pitch belongs.
 */
export function isPlatformOwnStorefront(vendor: {
  subdomain: string;
  customDomain?: string | null;
}): boolean {
  return vendor.subdomain === 'default' && !vendor.customDomain;
}

/**
 * The absolute URL a vendor's storefront answers on.
 *
 * Needed because the platform console has to send an operator *across* to a
 * vendor's host, and that host is not derivable from the current request — the
 * console is on `admin.`, and the vendor may be on a subdomain or on a domain
 * of their own entirely.
 *
 * An activated custom domain wins, because that is what their customers use
 * and therefore what their session belongs to.
 */
export function vendorStorefrontUrl(vendor: {
  subdomain: string;
  customDomain?: string | null;
}): string {
  const root =
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.NEXT_PUBLIC_BASE_URL ||
    'http://localhost:3000';

  if (vendor.customDomain) {
    const scheme = root.startsWith('http://') ? 'http://' : 'https://';
    return `${scheme}${vendor.customDomain}`;
  }

  try {
    const url = new URL(root);
    // `jollofhub.localhost:3000` resolves in every current browser, so the
    // split works in development without a hosts file.
    url.hostname = `${vendor.subdomain}.${url.hostname}`;
    return url.origin;
  } catch {
    return root;
  }
}
