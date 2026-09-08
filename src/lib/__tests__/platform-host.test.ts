/**
 * @jest-environment node
 */

import {
  isPlatformHost,
  isPlatformOwnStorefront,
  isPlatformPath,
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
    process.env.NODE_ENV = 'production';

    expect(isPlatformHost('admin.localhost')).toBe(false);
    expect(isPlatformHost('anything.com')).toBe(false);
  });

  it('accepts admin.localhost in development only', () => {
    delete process.env.PLATFORM_ADMIN_HOST;
    process.env.NODE_ENV = 'development';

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

    // A storefront or a vendor admin does not merely fail authorization on
    // `admin.` — it does not exist there.
    expect(platformHostAllows('/menu')).toBe(false);
    expect(platformHostAllows('/admin')).toBe(false);
    expect(platformHostAllows('/api/admin/menu/items')).toBe(false);
    expect(platformHostAllows('/checkout')).toBe(false);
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
