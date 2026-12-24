import { isPlatformPath } from '@/lib/platform-host';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { User, Address } from '@/types';

interface UserStore {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  setUser: (user: User) => void;
  updateProfile: (updates: Partial<User>) => Promise<void>;
  addAddress: (
    address: Omit<Address, 'id' | 'createdAt' | 'updatedAt'>
  ) => Promise<void>;
  updateAddress: (
    addressId: string,
    updates: Partial<Address>
  ) => Promise<void>;
  deleteAddress: (addressId: string) => Promise<void>;
  setDefaultAddress: (addressId: string) => Promise<void>;
  setLoading: (loading: boolean) => void;
  initializeAuth: () => Promise<void>;
  /** Asks whether the server still accepts this session. */
  checkSession: () => Promise<void>;
}

/** Where to sign in again, on the pages that are nothing without a session. */
function signInPage(): string | null {
  const { pathname } = window.location;
  if (pathname === '/admin/login' || pathname === '/platform/login') {
    return null;
  }
  if (pathname.startsWith('/admin')) return '/auth/login?redirect=/admin';
  if (isPlatformPath(pathname)) return '/platform/login';
  return null;
}

/**
 * Out of the admin or the console once the session has ended, because it
 * expired or the account was disabled. Middleware only reads the cookie, so it
 * would go on showing them with nothing in them: the cookie has to go as well.
 */
async function leavePrivatePages() {
  const destination = signInPage();
  if (!destination) return;

  await fetch('/api/auth/logout', { method: 'POST' }).catch(() => null);
  // A full load, so nothing read under the old session stays on screen.
  window.location.assign(destination);
}

export const useUserStore = create<UserStore>()(
  persist(
    (set, get) => ({
      user: null,
      isAuthenticated: false,
      isLoading: false,

      login: async (email: string, password: string) => {
        set({ isLoading: true });
        try {
          const response = await fetch('/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, password }),
          });

          const result = await response.json();

          if (response.ok && result.success) {
            // Ensure addresses is always an array
            const userWithAddresses = {
              ...result.data.user,
              addresses: result.data.user.addresses || [],
            };
            set({
              user: userWithAddresses,
              isAuthenticated: true,
              isLoading: false,
            });

            // Notify cart store about authentication change
            const { useCartStore } = await import('./cart-store');
            const cartStore = useCartStore.getState();
            cartStore.setAuthenticated(true);
            cartStore.setCurrentUserId(result.data.user.id);
          } else {
            throw new Error(result.error || 'Login failed');
          }
        } catch (error) {
          set({ isLoading: false });
          throw error;
        }
      },

      logout: async () => {
        const currentUser = get().user;

        try {
          await fetch('/api/auth/logout', {
            method: 'POST',
          });
        } catch (error) {
          console.error('Logout error:', error);
        } finally {
          set({ user: null, isAuthenticated: false });

          // Clear user-specific cart storage to prevent data leakage
          if (currentUser?.id && typeof window !== 'undefined') {
            try {
              localStorage.removeItem(`cart-storage-${currentUser.id}`);
            } catch (error) {
              console.error(
                'Failed to clear user cart storage on logout:',
                error
              );
            }
          }

          // Notify cart store about authentication change
          const { useCartStore } = await import('./cart-store');
          const cartStore = useCartStore.getState();
          cartStore.setAuthenticated(false);
          cartStore.setCurrentUserId(null);
        }
      },

      setUser: (user: User) => {
        // Ensure addresses is always an array
        const userWithAddresses = {
          ...user,
          addresses: user.addresses || [],
        };
        set({ user: userWithAddresses, isAuthenticated: true });

        // Notify cart store about authentication change
        import('./cart-store').then(({ useCartStore }) => {
          const cartStore = useCartStore.getState();
          cartStore.setAuthenticated(true);
          cartStore.setCurrentUserId(user.id);
        });
      },

      updateProfile: async (updates: Partial<User>) => {
        const currentUser = get().user;
        if (!currentUser) return;

        set({ isLoading: true });
        try {
          const response = await fetch(`/api/users/${currentUser.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(updates),
          });

          const result = await response.json();

          if (response.ok && result.success) {
            set({ user: result.data, isLoading: false });
          } else {
            throw new Error(result.error || 'Profile update failed');
          }
        } catch (error) {
          set({ isLoading: false });
          throw error;
        }
      },

      addAddress: async (
        address: Omit<Address, 'id' | 'createdAt' | 'updatedAt'>
      ) => {
        const currentUser = get().user;
        if (!currentUser) return;

        set({ isLoading: true });
        try {
          const response = await fetch(
            `/api/users/${currentUser.id}/addresses`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(address),
            }
          );

          const result = await response.json();

          if (response.ok && result.success) {
            const updatedUser = {
              ...currentUser,
              addresses: [...(currentUser.addresses || []), result.data],
            };
            set({ user: updatedUser, isLoading: false });
          } else {
            throw new Error(result.error || 'Address creation failed');
          }
        } catch (error) {
          set({ isLoading: false });
          throw error;
        }
      },

      setDefaultAddress: async (addressId: string) => {
        const currentUser = get().user;
        if (!currentUser) return;

        set({ isLoading: true });
        try {
          const response = await fetch(
            `/api/users/${currentUser.id}/addresses/${addressId}/default`,
            {
              method: 'PATCH',
            }
          );

          const result = await response.json();

          if (response.ok && result.success) {
            const updatedAddresses = (currentUser.addresses || []).map(
              addr => ({
                ...addr,
                isDefault: addr.id === addressId,
              })
            );

            const updatedUser = {
              ...currentUser,
              addresses: updatedAddresses,
            };
            set({ user: updatedUser, isLoading: false });
          } else {
            throw new Error(result.error || 'Default address update failed');
          }
        } catch (error) {
          set({ isLoading: false });
          throw error;
        }
      },

      updateAddress: async (addressId: string, updates: Partial<Address>) => {
        const currentUser = get().user;
        if (!currentUser) return;

        set({ isLoading: true });
        try {
          const response = await fetch(
            `/api/users/${currentUser.id}/addresses/${addressId}`,
            {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(updates),
            }
          );

          const result = await response.json();

          if (response.ok && result.success) {
            const updatedAddresses = (currentUser.addresses || []).map(addr =>
              addr.id === addressId ? result.data : addr
            );

            const updatedUser = {
              ...currentUser,
              addresses: updatedAddresses,
            };
            set({ user: updatedUser, isLoading: false });
          } else {
            throw new Error(result.error || 'Address update failed');
          }
        } catch (error) {
          set({ isLoading: false });
          throw error;
        }
      },

      deleteAddress: async (addressId: string) => {
        const currentUser = get().user;
        if (!currentUser) return;

        set({ isLoading: true });
        try {
          const response = await fetch(
            `/api/users/${currentUser.id}/addresses/${addressId}`,
            {
              method: 'DELETE',
            }
          );

          const result = await response.json();

          if (response.ok && result.success) {
            const updatedAddresses = (currentUser.addresses || []).filter(
              addr => addr.id !== addressId
            );

            const updatedUser = {
              ...currentUser,
              addresses: updatedAddresses,
            };
            set({ user: updatedUser, isLoading: false });
          } else {
            throw new Error(result.error || 'Address deletion failed');
          }
        } catch (error) {
          set({ isLoading: false });
          throw error;
        }
      },

      setLoading: (loading: boolean) => {
        set({ isLoading: loading });
      },

      initializeAuth: async () => {
        set({ isLoading: true });
        try {
          const response = await fetch('/api/auth/me');

          if (response.ok) {
            const result = await response.json();
            if (result.success) {
              // Ensure addresses is always an array
              const userWithAddresses = {
                ...result.data,
                addresses: result.data.addresses || [],
              };
              set({ user: userWithAddresses, isAuthenticated: true });

              // Notify cart store about authentication change
              const { useCartStore } = await import('./cart-store');
              const cartStore = useCartStore.getState();
              cartStore.setAuthenticated(true);
              cartStore.setCurrentUserId(result.data.id);
            } else {
              // User is not authenticated
              set({ user: null, isAuthenticated: false });

              // Notify cart store about authentication change
              const { useCartStore } = await import('./cart-store');
              const cartStore = useCartStore.getState();
              cartStore.setAuthenticated(false);
              cartStore.setCurrentUserId(null);
            }
          } else {
            // User is not authenticated
            set({ user: null, isAuthenticated: false });

            // Notify cart store about authentication change
            const { useCartStore } = await import('./cart-store');
            const cartStore = useCartStore.getState();
            cartStore.setAuthenticated(false);
            cartStore.setCurrentUserId(null);

            if (response.status === 401) await leavePrivatePages();
          }
        } catch (error) {
          console.error('Auth initialization error:', error);
          // On error, assume user is not authenticated
          set({ user: null, isAuthenticated: false });

          // Notify cart store about authentication change
          const { useCartStore } = await import('./cart-store');
          const cartStore = useCartStore.getState();
          cartStore.setAuthenticated(false);
          cartStore.setCurrentUserId(null);
        } finally {
          set({ isLoading: false });
        }
      },

      checkSession: async () => {
        if (!get().isAuthenticated && !signInPage()) return;

        const response = await fetch('/api/auth/me').catch(() => null);
        if (response?.status === 401) await get().initializeAuth();
      },
    }),
    {
      name: 'user-storage',
      partialize: state => ({
        user: state.user,
        isAuthenticated: state.isAuthenticated,
      }),
    }
  )
);
