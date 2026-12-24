import type { CartItem } from '@/types';

import { useCartStore } from '../cart-store';
import { useUserStore } from '../user-store';

const GUEST_KEY = 'cart-storage-guest';

const line = (menuItemId: string, quantity: number): CartItem => ({
  id: menuItemId,
  menuItemId,
  name: menuItemId,
  quantity,
  unitPrice: 5,
  totalPrice: 5 * quantity,
  selectedCustomizations: [],
});

/** A stand-in for the server's cart: GET reads it, sync adds to it. */
let serverCart: CartItem[];
let calls: string[];
/** The status the next sync answers with instead of merging. */
let failSyncWith: number | null;

beforeEach(() => {
  localStorage.clear();
  serverCart = [];
  calls = [];
  failSyncWith = null;
  jest.spyOn(console, 'error').mockImplementation(() => {});

  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? 'GET'} ${url}`);
    if (url === '/api/cart/sync') {
      if (failSyncWith) {
        const status = failSyncWith;
        failSyncWith = null;
        return { status, json: async () => ({ success: false, error: 'No' }) };
      }
      const { items } = JSON.parse(String(init?.body)) as { items: CartItem[] };
      for (const item of items) {
        const existing = serverCart.find(s => s.menuItemId === item.menuItemId);
        serverCart = existing
          ? serverCart.map(s =>
              s === existing
                ? line(s.menuItemId, s.quantity + item.quantity)
                : s
            )
          : [...serverCart, item];
      }
    }
    return {
      status: 200,
      json: async () => ({ success: true, data: { items: serverCart } }),
    };
  }) as unknown as typeof fetch;

  useUserStore.setState({ user: null, isAuthenticated: false });
  useCartStore.setState({ items: [], isAuthenticated: false, syncError: null });
});

afterEach(() => jest.restoreAllMocks());

/** Sign in as `setUser` does, without waiting on its dynamic import. */
async function signIn() {
  useUserStore.setState({
    user: { id: 'u1' } as never,
    isAuthenticated: true,
  });
  useCartStore.getState().setAuthenticated(true);
  // Several parts of the page ask for the cart at the same moment.
  await Promise.all([
    useCartStore.getState().syncCart(),
    useCartStore.getState().loadServerCart(),
  ]);
}

/** What a page load does: the saved cart is back, and nobody is signed in yet. */
async function reloadPage() {
  useCartStore.setState({ isAuthenticated: false });
  await useCartStore.persist.rehydrate();
  await signIn();
}

const quantities = () =>
  Object.fromEntries(
    useCartStore.getState().items.map(i => [i.menuItemId, i.quantity])
  );

describe('the cart around a sign-in', () => {
  it('stays the same however often the page is loaded', async () => {
    serverCart = [line('jollof', 2)];
    await signIn();
    for (let load = 0; load < 5; load++) await reloadPage();

    expect(quantities()).toEqual({ jollof: 2 });
    expect(calls).not.toContain('POST /api/cart/sync');
  });

  it('adds a guest’s cart to the saved one, once', async () => {
    serverCart = [line('jollof', 1)];
    useCartStore.getState().addItemLocally(line('jollof', 2));
    useCartStore.getState().addItemLocally(line('plantain', 1));

    await signIn();
    expect(quantities()).toEqual({ jollof: 3, plantain: 1 });
    expect(localStorage.getItem(GUEST_KEY)).toBeNull();

    await reloadPage();
    expect(quantities()).toEqual({ jollof: 3, plantain: 1 });
    expect(calls.filter(c => c === 'POST /api/cart/sync')).toHaveLength(1);
  });

  it('keeps a guest’s cart when the server is down, and tries again', async () => {
    useCartStore.getState().addItemLocally(line('jollof', 2));
    failSyncWith = 503;
    await signIn();
    // Still on screen, and still waiting.
    expect(quantities()).toEqual({ jollof: 2 });
    expect(localStorage.getItem(GUEST_KEY)).not.toBeNull();
    expect(serverCart).toEqual([]);

    await useCartStore.getState().syncCart();
    expect(quantities()).toEqual({ jollof: 2 });
    expect(serverCart).toHaveLength(1);
    expect(localStorage.getItem(GUEST_KEY)).toBeNull();
  });

  it('gives up on a guest’s cart the server will never accept', async () => {
    serverCart = [line('plantain', 1)];
    useCartStore.getState().addItemLocally(line('jollof', 2));
    failSyncWith = 400;
    await signIn();

    await useCartStore.getState().syncCart();
    expect(quantities()).toEqual({ plantain: 1 });
  });

  it('leaves nothing for the next customer after signing out', async () => {
    serverCart = [line('jollof', 2)];
    await signIn();
    useUserStore.setState({ user: null, isAuthenticated: false });
    useCartStore.getState().setAuthenticated(false);
    serverCart = [];

    await signIn();
    expect(quantities()).toEqual({});
  });
});
