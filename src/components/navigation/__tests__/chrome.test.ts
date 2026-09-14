import { hasStorefrontChrome } from '@/components/navigation/chrome';

describe('hasStorefrontChrome', () => {
  it.each([
    '/',
    '/menu',
    '/menu/items/jollof-rice',
    '/packages',
    '/checkout',
    '/orders',
    '/profile',
    '/about',
    '/contact',
    '/auth/login',
    '/signup',
    '/for-restaurants',
  ])('keeps the storefront chrome on %s', pathname => {
    expect(hasStorefrontChrome(pathname)).toBe(true);
  });

  it.each(['/admin', '/admin/orders', '/admin/menu/new', '/admin/settings'])(
    'drops it on the vendor admin at %s',
    pathname => {
      expect(hasStorefrontChrome(pathname)).toBe(false);
    }
  );

  // The regression this predicate exists to stop. Three separate copies of the
  // rule each checked only for `/admin`, so the operator console rendered a
  // diner's navbar, a restaurant's footer and a shopping cart on top of the
  // page used to suspend that restaurant.
  it.each([
    '/platform',
    '/platform/audit',
    '/platform/domains',
    '/platform/login',
  ])('drops it on the platform console at %s', pathname => {
    expect(hasStorefrontChrome(pathname)).toBe(false);
  });

  it('is not fooled by a storefront path that merely starts with the word', () => {
    expect(hasStorefrontChrome('/administrators')).toBe(true);
    expect(hasStorefrontChrome('/platforms')).toBe(true);
  });

  it('assumes the storefront before a path is known', () => {
    expect(hasStorefrontChrome(null)).toBe(true);
  });
});
