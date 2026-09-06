/**
 * Screen Reader Utilities Tests
 *
 * These exercise the real jsdom DOM (the utilities append a live region to
 * document.body) rather than a hand-rolled document mock.
 */

import {
  announceToScreenReader,
  announceNavigation,
  announceCartOperation,
  announceCustomizationChange,
  announcePriceUpdate,
  announceValidationError,
  announceFormSuccess,
  announceGalleryNavigation,
  getKeyboardInstructions,
  initializeScreenReaderSupport,
} from '../screen-reader';

const REGION_ID = 'screen-reader-announcements';

function region(): HTMLElement | null {
  return document.getElementById(REGION_ID);
}

jest.useFakeTimers();

beforeEach(() => {
  document.body.innerHTML = '';
});

afterEach(() => {
  jest.clearAllTimers();
});

describe('Screen Reader Utilities', () => {
  describe('announceToScreenReader', () => {
    it('creates the live region if it does not exist', () => {
      expect(region()).toBeNull();

      announceToScreenReader('Test message');

      const el = region();
      expect(el).not.toBeNull();
      expect(el?.getAttribute('aria-live')).toBe('polite');
      expect(el?.getAttribute('aria-atomic')).toBe('true');
      expect(el?.parentElement).toBe(document.body);
    });

    it('reuses an existing live region', () => {
      announceToScreenReader('First');
      const first = region();

      announceToScreenReader('Second');
      expect(region()).toBe(first);
      expect(document.querySelectorAll(`#${REGION_ID}`)).toHaveLength(1);
    });

    it('updates aria-live when the priority changes', () => {
      announceToScreenReader('Polite message');
      expect(region()?.getAttribute('aria-live')).toBe('polite');

      announceToScreenReader('Urgent message', 'assertive');
      expect(region()?.getAttribute('aria-live')).toBe('assertive');
    });

    it('sets the message after the requested delay', () => {
      announceToScreenReader('Test message', 'assertive', 100);
      expect(region()?.textContent).toBe('');

      jest.advanceTimersByTime(100);
      expect(region()?.textContent).toBe('Test message');
    });

    it('clears the message after the announcement', () => {
      announceToScreenReader('Test message');

      jest.advanceTimersByTime(0);
      expect(region()?.textContent).toBe('Test message');

      jest.advanceTimersByTime(1000);
      expect(region()?.textContent).toBe('');
    });
  });

  describe('announceNavigation', () => {
    it('announces navigation with the page name only', () => {
      announceNavigation('Product Page');
      jest.advanceTimersByTime(500);
      expect(region()?.textContent).toBe('Navigated to Product Page.');
    });

    it('announces navigation with a breadcrumb path', () => {
      announceNavigation('Product Page', ['Home', 'Menu', 'Items']);
      jest.advanceTimersByTime(500);
      expect(region()?.textContent).toBe(
        'Navigated to Product Page. Navigation path: Home > Menu > Items'
      );
    });
  });

  describe('announceCartOperation', () => {
    it('announces an item added to the cart', () => {
      announceCartOperation('added', 'Jollof Rice', 2, 5);
      jest.advanceTimersByTime(0);
      expect(region()?.textContent).toBe(
        'Jollof Rice (2 items) added to cart. Cart now has 5 items.'
      );
    });

    it('announces an item removed from the cart', () => {
      announceCartOperation('removed', 'Jollof Rice', undefined, 3);
      jest.advanceTimersByTime(0);
      expect(region()?.textContent).toBe(
        'Jollof Rice removed from cart. Cart now has 3 items.'
      );
    });

    it('announces a quantity update', () => {
      announceCartOperation('updated', 'Jollof Rice', 3);
      jest.advanceTimersByTime(0);
      expect(region()?.textContent).toBe('Jollof Rice quantity updated to 3.');
    });
  });

  describe('announceCustomizationChange', () => {
    it('announces a customization with a price increase', () => {
      announceCustomizationChange('Spice Level', 'Extra Hot', 2.5);
      jest.advanceTimersByTime(0);
      expect(region()?.textContent).toBe(
        'Spice Level changed to Extra Hot. This adds $2.50 to the total price.'
      );
    });

    it('announces a customization with a price decrease', () => {
      announceCustomizationChange('Size', 'Small', -1.0);
      jest.advanceTimersByTime(0);
      expect(region()?.textContent).toBe(
        'Size changed to Small. This saves $1.00 to the total price.'
      );
    });

    it('announces a customization without a price change', () => {
      announceCustomizationChange('Preparation', 'Well Done');
      jest.advanceTimersByTime(0);
      expect(region()?.textContent).toBe('Preparation changed to Well Done.');
    });
  });

  describe('announcePriceUpdate', () => {
    it('announces a price update with context', () => {
      announcePriceUpdate(15.99, 'with customizations');
      jest.advanceTimersByTime(0);
      expect(region()?.textContent).toBe(
        'Price updated with customizations: $15.99'
      );
    });

    it('announces a price update without context', () => {
      announcePriceUpdate(12.5);
      jest.advanceTimersByTime(0);
      expect(region()?.textContent).toBe('Price updated: $12.50');
    });
  });

  describe('announceValidationError', () => {
    it('announces a validation error with assertive priority', () => {
      announceValidationError('Spice Level', 'This field is required');
      jest.advanceTimersByTime(0);
      expect(region()?.textContent).toBe(
        'Error in Spice Level: This field is required'
      );
      expect(region()?.getAttribute('aria-live')).toBe('assertive');
    });
  });

  describe('announceFormSuccess', () => {
    it('announces a form success', () => {
      announceFormSuccess('Add to cart', 'Item added successfully');
      jest.advanceTimersByTime(0);
      expect(region()?.textContent).toBe(
        'Add to cart successful. Item added successfully'
      );
    });
  });

  describe('announceGalleryNavigation', () => {
    it('announces gallery navigation with an image name', () => {
      announceGalleryNavigation(2, 5, 'Jollof Rice');
      jest.advanceTimersByTime(0);
      expect(region()?.textContent).toBe('Image 3 of 5 Jollof Rice');
    });

    it('announces gallery navigation without an image name', () => {
      announceGalleryNavigation(0, 3);
      jest.advanceTimersByTime(0);
      expect(region()?.textContent).toBe('Image 1 of 3');
    });
  });

  describe('getKeyboardInstructions', () => {
    it('returns instructions for a gallery', () => {
      expect(getKeyboardInstructions('gallery')).toBe(
        'Use arrow keys to navigate between images, or click on thumbnails below.'
      );
    });

    it('returns instructions for a carousel', () => {
      expect(getKeyboardInstructions('carousel')).toBe(
        'Use arrow keys or scroll horizontally to view more items.'
      );
    });

    it('returns default instructions for an unknown component', () => {
      expect(getKeyboardInstructions('unknown')).toBe(
        'Use tab to navigate, enter to activate.'
      );
    });
  });

  describe('initializeScreenReaderSupport', () => {
    it('creates the live region if it does not exist', () => {
      initializeScreenReaderSupport();

      const el = region();
      expect(el).not.toBeNull();
      expect(el?.getAttribute('aria-live')).toBe('polite');
      expect(el?.getAttribute('aria-atomic')).toBe('true');
    });

    it('creates the skip link if it does not exist', () => {
      initializeScreenReaderSupport();

      const skipLink = document.querySelector('.skip-link');
      expect(skipLink).not.toBeNull();
      expect(skipLink?.getAttribute('href')).toBe('#main-content');
      expect(document.body.firstChild).toBe(skipLink);
    });

    it('does not create elements if they already exist', () => {
      initializeScreenReaderSupport();
      initializeScreenReaderSupport();

      expect(document.querySelectorAll(`#${REGION_ID}`)).toHaveLength(1);
      expect(document.querySelectorAll('.skip-link')).toHaveLength(1);
    });
  });
});
