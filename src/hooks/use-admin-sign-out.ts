'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

import { useUserStore } from '@/stores/user-store';

/**
 * Sign out of the vendor admin, for real.
 *
 * What this replaces was not a weak sign-out; it was not a sign-out at all:
 *
 * ```ts
 * document.cookie = 'admin-token=; path=/; expires=Thu, 01 Jan 1970 …';
 * router.push('/admin/login');
 * ```
 *
 * Three things wrong with it. There is no cookie named `admin-token` anywhere
 * in this codebase — the session is `auth-token`. That cookie is `httpOnly`,
 * so script cannot clear it whatever it is called. And the client store kept
 * its user, so the app still believed it was signed in. The button navigated
 * to the login page of a session that was still wide open — on a terminal
 * behind a service counter, the next person to touch it inherits the account.
 *
 * `POST /api/auth/logout` is the only thing that can clear an httpOnly cookie,
 * and `useUserStore.logout()` calls it and then drops the local user and the
 * cached cart. The redirect happens after both, so nothing races.
 */
export function useAdminSignOut() {
  const router = useRouter();
  const logout = useUserStore(state => state.logout);
  const [isSigningOut, setIsSigningOut] = useState(false);

  async function signOut() {
    if (isSigningOut) return;
    setIsSigningOut(true);

    try {
      await logout();
      router.push('/admin/login');
      // The server component tree still holds the signed-in render; without
      // this the login page can flash the previous session's chrome.
      router.refresh();
    } finally {
      setIsSigningOut(false);
    }
  }

  return { signOut, isSigningOut };
}
