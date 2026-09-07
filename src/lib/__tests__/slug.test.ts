/**
 * @jest-environment node
 */
import { slugify } from '../slug';

describe('slugify', () => {
  it.each([
    ['Smokey Jollof Rice', 'smokey-jollof-rice'],
    ['Egusi Soup & Yam', 'egusi-soup-yam'],
    ["Mama's Special", 'mamas-special'],
    ['Rice, Beans & Plantain', 'rice-beans-plantain'],
    ['  Padded   Name  ', 'padded-name'],
    ['Already-Hyphenated', 'already-hyphenated'],
    ['snake_case_name', 'snake-case-name'],
    ['Multiple   Spaces', 'multiple-spaces'],
    ['UPPERCASE', 'uppercase'],
    ['Item 2 (Large)', 'item-2-large'],
  ])('%p -> %p', (input, expected) => {
    expect(slugify(input)).toBe(expected);
  });

  it('folds accents to their base letter instead of dropping them', () => {
    // The old implementation stripped the letter with the accent, so `Àkàrà`
    // became `kr` — an unreadable and near-collision-prone slug.
    expect(slugify('Àkàrà')).toBe('akara');
    expect(slugify('Café Jollof')).toBe('cafe-jollof');
    expect(slugify('Crème Brûlée')).toBe('creme-brulee');
  });

  it('never returns an empty slug', () => {
    // An empty slug would produce the URL of the listing page.
    expect(slugify('!!!')).toBe('item');
    expect(slugify('')).toBe('item');
    expect(slugify('   ')).toBe('item');
    expect(slugify('---')).toBe('item');
  });

  it('produces a URL-safe result for any input', () => {
    const inputs = [
      'Ñoquis & Co.',
      '#1 Best Seller!',
      'a/b\\c',
      '<script>alert(1)</script>',
      '100% Beef',
      'Tea + Coffee',
    ];
    for (const input of inputs) {
      const slug = slugify(input);
      expect(slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      expect(encodeURIComponent(slug)).toBe(slug);
    }
  });

  it('is stable — slugifying a slug returns the same slug', () => {
    for (const input of ['Egusi Soup & Yam', 'Àkàrà', 'Item 2 (Large)']) {
      const once = slugify(input);
      expect(slugify(once)).toBe(once);
    }
  });
});
