/**
 * The two restaurants every browser test runs against, and where they live.
 *
 * Two, because on this platform the costly mistakes are the ones that show one
 * restaurant's data on another's site, and a single store cannot reveal them.
 *
 * Browsers send any `*.localhost` name to this machine. The middle label is
 * needed: `extractSubdomain` reads a two-part host as the default store.
 */
export const PORT = 3100;

/** The same build, with everything in `src/lib/launch.ts` switched on. */
export const LAUNCHED_PORT = 3101;

export function storeUrl(
  subdomain: 'default' | 'rival',
  port: number = PORT
): string {
  return `http://${subdomain}.e2e.localhost:${port}`;
}

/** The operator console, on a host of its own. */
export const CONSOLE_URL = `http://admin.e2e.localhost:${PORT}`;

/** Runs the platform. Like everyone, they belong to a restaurant on paper. */
export const OPERATOR = {
  name: 'Ola Operator',
  email: 'operator@platform.example.com',
};

/** A dish both restaurants sell, under one slug, as different dishes. */
export const SHARED_SLUG = 'smokey-jollof-rice';

export const STORES = {
  default: {
    url: storeUrl('default'),
    name: 'Test Kitchen',
    description: 'Fire-wood smoked rice',
    price: '18.00',
  },
  rival: {
    url: storeUrl('rival'),
    name: 'Rival Kitchen',
    description: 'Party rice from the rival kitchen',
    price: '4,500.00',
  },
} as const;

/** An order waiting for Test Kitchen to confirm. */
export const SEEDED_ORDER = 'E2E-0001';

/** What that order said when it was placed. The menu and address book differ. */
export const ORDERED = { dish: 'Plantain As Ordered', street: '7 Old Road' };

/** The rival's dish that `menu.spec.ts` takes off sale. Its tag must survive. */
export const DAILY = {
  name: 'Stew Of The Day',
  slug: 'stew-of-the-day',
  tag: 'smoky',
};

/** A package both restaurants have, under one slug, at different prices. */
export const PACKAGE = {
  name: 'Family Box',
  slug: 'family-box',
  price: { default: '40.00', rival: '9,000.00' },
};

/** Works at the rival until `accounts.spec.ts` disables them. */
export const FORMER_STAFF = {
  name: 'Femi Former',
  email: 'former@rival.example.com',
};

/** Sold by the rival only. */
export const RIVAL_ONLY_SLUG = 'rival-special';
