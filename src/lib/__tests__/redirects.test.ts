/**
 * Tests for redirect utilities
 */

import {
  getRedirectUrl,
  getSuggestedUrls,
  isValidInternalUrl,
} from '../redirects';

// getSuggestedUrls / getRedirectUrl call fetch() against the menu + packages
// APIs. In jsdom there is no server, so stub fetch with representative data.
const apiItems = [
  { name: 'Jollof Rice', slug: 'jollof-rice' },
  { name: 'Egusi Soup', slug: 'egusi-soup' },
  { name: 'Suya Platter', slug: 'suya-platter' },
];

beforeEach(() => {
  global.fetch = jest.fn(() =>
    Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ success: true, data: apiItems }),
      text: () => Promise.resolve(''),
    })
  ) as unknown as typeof fetch;
});

describe('Redirect utilities', () => {
  describe('getRedirectUrl', () => {
    it('should redirect legacy item URLs', async () => {
      expect(await getRedirectUrl('/item/jollof-rice')).toBe(
        '/menu/items/jollof-rice'
      );
      expect(await getRedirectUrl('/product/jollof-rice')).toBe(
        '/menu/items/jollof-rice'
      );
      expect(await getRedirectUrl('/meal/jollof-rice')).toBe(
        '/menu/items/jollof-rice'
      );
    });

    it('should redirect legacy package URLs', async () => {
      expect(await getRedirectUrl('/package/family-feast')).toBe(
        '/packages/family-feast'
      );
      expect(await getRedirectUrl('/bundle/family-feast')).toBe(
        '/packages/family-feast'
      );
      expect(await getRedirectUrl('/deal/family-feast')).toBe(
        '/packages/family-feast'
      );
    });

    it('should redirect common typos', async () => {
      expect(await getRedirectUrl('/manu/')).toBe('/menu/');
      expect(await getRedirectUrl('/packges/')).toBe('/packages/');
      expect(await getRedirectUrl('/pakages/')).toBe('/packages/');
    });

    it('should return null for valid URLs', async () => {
      expect(await getRedirectUrl('/menu/items/jollof-rice')).toBe(null);
      expect(await getRedirectUrl('/packages/family-feast')).toBe(null);
      expect(await getRedirectUrl('/menu')).toBe(null);
    });

    it('should handle URLs with query parameters', async () => {
      expect(await getRedirectUrl('/item/jollof-rice?variant=spicy')).toBe(
        '/menu/items/jollof-rice?variant=spicy'
      );
    });
  });

  describe('getSuggestedUrls', () => {
    it('should always include main pages', async () => {
      const suggestions = await getSuggestedUrls('/invalid-path', {
        packages: true,
      });

      expect(suggestions).toEqual(
        expect.arrayContaining([
          { label: 'Home', href: '/' },
          { label: 'Menu', href: '/menu' },
          { label: 'Packages', href: '/packages' },
        ])
      );
    });

    it('should suggest menu items for menu-related paths', async () => {
      const suggestions = await getSuggestedUrls('/menu/invalid-item', {
        packages: true,
      });

      expect(suggestions.length).toBeGreaterThan(3);
      expect(suggestions.some(s => s.href.includes('/menu/items/'))).toBe(true);
    });

    it('should suggest packages for package-related paths', async () => {
      const suggestions = await getSuggestedUrls('/package/invalid-package', {
        packages: true,
      });

      expect(suggestions.length).toBeGreaterThan(3);
      expect(suggestions.some(s => s.href.includes('/packages/'))).toBe(true);
    });

    it('should not mention packages while they are switched off', async () => {
      const suggestions = await getSuggestedUrls('/packages/family-feast', {
        packages: false,
      });

      expect(suggestions.map(s => s.href)).toEqual(['/', '/menu']);
      expect(fetch).not.toHaveBeenCalled();
    });

    it("should ask the restaurant's own site, not one fixed address", async () => {
      await getSuggestedUrls('/menu/invalid-item', { packages: false });

      expect(fetch).toHaveBeenCalledWith('/api/menu/items');
    });
  });

  describe('isValidInternalUrl', () => {
    it('should validate correct internal URLs', () => {
      expect(isValidInternalUrl('/')).toBe(true);
      expect(isValidInternalUrl('/menu')).toBe(true);
      expect(isValidInternalUrl('/menu/items/jollof-rice')).toBe(true);
      expect(isValidInternalUrl('/packages')).toBe(true);
      expect(isValidInternalUrl('/packages/family-feast')).toBe(true);
      expect(isValidInternalUrl('/auth/login')).toBe(true);
      expect(isValidInternalUrl('/profile')).toBe(true);
    });

    it('should reject invalid URLs', () => {
      expect(isValidInternalUrl('/invalid/path')).toBe(false);
      expect(isValidInternalUrl('/menu/items/')).toBe(false);
      expect(isValidInternalUrl('/packages/')).toBe(false);
      expect(isValidInternalUrl('/auth/invalid')).toBe(false);
    });

    it('should handle malformed URLs gracefully', () => {
      expect(isValidInternalUrl('not-a-url')).toBe(false);
      expect(isValidInternalUrl('')).toBe(false);
    });
  });
});
