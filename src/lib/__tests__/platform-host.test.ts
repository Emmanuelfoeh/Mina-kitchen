/**
 * @jest-environment node
 */

import {
  isMarketingHost,
  isPlatformHost,
  isPlatformOwnStorefront,
  isPlatformPath,
  marketingHost,
  marketingHostAllows,
  platformHostAllows,
} from '@/lib/platform-host';

const ORIGINAL = { ...process.env };

afterEach(() => {
  process.env = { ...ORIGINAL };
});

describe('which plane a request is on', () => {
  it('matches the configured platform host', () => {
    process.env.PLATFORM_ADMIN_HOST = 'admin.minakitchen.ca';

    expect(isPlatformHost('admin.minakitchen.ca')).toBe(true);
    expect(isPlatformHost('ADMIN.MINAKITCHEN.CA')).toBe(true);
    expect(isPlatformHost('admin.minakitchen.ca:3000')).toBe(true);
  });

  it('does not match a vendor host', () => {
    process.env.PLATFORM_ADMIN_HOST = 'admin.minakitchen.ca';

    expect(isPlatformHost('jollofhub.minakitchen.ca')).toBe(false);
    expect(isPlatformHost('minakitchen.ca')).toBe(false);
    // The one that matters: a vendor cannot reach the platform plane by
    // claiming a lookalike domain.
    expect(isPlatformHost('admin.minakitchen.ca.evil.com')).toBe(false);
    expect(isPlatformHost('notadmin.minakitchen.ca')).toBe(false);
  });

  it('is unreachable in production when unconfigured', () => {
    // Being misconfigured should close the platform plane, not open it.
    delete process.env.PLATFORM_ADMIN_HOST;
    Object.assign(process.env, { NODE_ENV: 'production' });

    expect(isPlatformHost('admin.localhost')).toBe(false);
    expect(isPlatformHost('anything.com')).toBe(false);
  });

  it('accepts admin.localhost in development only', () => {
    delete process.env.PLATFORM_ADMIN_HOST;
    Object.assign(process.env, { NODE_ENV: 'development' });

    expect(isPlatformHost('admin.localhost')).toBe(true);
    expect(isPlatformHost('admin.localhost:3000')).toBe(true);
    expect(isPlatformHost('localhost')).toBe(false);
  });
});

describe('the platform URL space', () => {
  it('recognises its own paths', () => {
    expect(isPlatformPath('/platform')).toBe(true);
    expect(isPlatformPath('/platform/domains')).toBe(true);
    expect(isPlatformPath('/admin')).toBe(false);
    // Not a prefix match on the string — a vendor route that merely starts
    // with the same letters is not the platform plane.
    expect(isPlatformPath('/platformer')).toBe(false);
  });

  it('serves nothing of the vendor product on the platform host', () => {
    expect(platformHostAllows('/platform')).toBe(true);
    expect(platformHostAllows('/api/platform/metrics')).toBe(true);
    expect(platformHostAllows('/api/auth/login')).toBe(true);
    expect(platformHostAllows('/api/auth/logout')).toBe(true);
    expect(platformHostAllows('/api/auth/me')).toBe(true);

    // A storefront or a vendor admin does not merely fail authorization on
    // `admin.` — it does not exist there.
    expect(platformHostAllows('/menu')).toBe(false);
    expect(platformHostAllows('/admin')).toBe(false);
    expect(platformHostAllows('/api/admin/menu/items')).toBe(false);
    expect(platformHostAllows('/checkout')).toBe(false);
    expect(platformHostAllows('/api/auth/register')).toBe(false);
    expect(platformHostAllows('/api/auth/accept-invitation')).toBe(false);
  });
});

describe('where the platform may advertise itself', () => {
  it('does on its own flagship storefront', () => {
    expect(
      isPlatformOwnStorefront({ subdomain: 'default', customDomain: null })
    ).toBe(true);
  });

  it('does not on a vendor’s subdomain', () => {
    expect(
      isPlatformOwnStorefront({ subdomain: 'jollofhub', customDomain: null })
    ).toBe(false);
  });

  it('does not once the flagship is on its own domain', () => {
    // At that point it reads as a restaurant's site, not the platform's
    // shopfront, and inviting its diners to open a competing store is
    // somewhere between tactless and a breach of what a vendor pays for.
    expect(
      isPlatformOwnStorefront({
        subdomain: 'default',
        customDomain: 'minakitchen.ca',
      })
    ).toBe(false);
  });
});

describe('the marketing host', () => {
  const original = process.env.PLATFORM_MARKETING_HOST;

  afterEach(() => {
    if (original === undefined) delete process.env.PLATFORM_MARKETING_HOST;
    else process.env.PLATFORM_MARKETING_HOST = original;
  });

  it('recognises the configured host, port and case included', () => {
    process.env.PLATFORM_MARKETING_HOST = 'minakitchen.ca';

    expect(isMarketingHost('minakitchen.ca')).toBe(true);
    expect(isMarketingHost('MinaKitchen.CA')).toBe(true);
    expect(isMarketingHost('minakitchen.ca:3000')).toBe(true);
  });

  // The whole point: a restaurant's own host is never the marketing site.
  it('is not a vendor subdomain or a custom domain', () => {
    process.env.PLATFORM_MARKETING_HOST = 'minakitchen.ca';

    expect(isMarketingHost('jollofhub.minakitchen.ca')).toBe(false);
    expect(isMarketingHost('jollofhub.com')).toBe(false);
    expect(isMarketingHost('admin.minakitchen.ca')).toBe(false);
  });

  // Unset must leave an existing deployment exactly as it was: the apex keeps
  // resolving the `default` vendor until someone opts in.
  it('matches nothing when unset', () => {
    delete process.env.PLATFORM_MARKETING_HOST;

    expect(isMarketingHost('minakitchen.ca')).toBe(false);
    expect(marketingHost()).toBeNull();
  });

  it('serves the pitch, signup and contact — and nothing of a restaurant', () => {
    for (const allowed of ['/', '/for-restaurants', '/signup', '/contact']) {
      expect(marketingHostAllows(allowed)).toBe(true);
    }

    for (const refused of [
      '/menu',
      '/packages',
      '/checkout',
      '/orders',
      '/admin',
      '/admin/login',
      '/platform',
      '/auth/login',
    ]) {
      expect(marketingHostAllows(refused)).toBe(false);
    }
  });

  // Verification links are built from the vendor's own host, because that is
  // where the session cookie has to land. Serving the route here would invite
  // one to be minted on a host that refuses it.
  it('does not serve email verification', () => {
    expect(marketingHostAllows('/auth/verify-email')).toBe(false);
  });
});
