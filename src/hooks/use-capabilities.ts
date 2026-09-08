'use client';

import { useEffect, useState } from 'react';

import { capabilitiesFor, type Capability } from '@/lib/permissions';
import { useUserStore } from '@/stores/user-store';

/**
 * What the signed-in user may do, on the client.
 *
 * Derived from the same table the server enforces from (`lib/permissions.ts`),
 * so the two cannot disagree about what a role includes. This is **presentation
 * only** — it decides what to render, never what is allowed. Every route
 * re-checks, and a user who edits their own store in dev tools gets a 403.
 *
 * The role comes from the user store when it has one, and is fetched only when
 * the store is cold — a hard refresh into /admin would otherwise render the
 * sidebar of someone with no role at all.
 */
export function useCapabilities() {
  const storedUser = useUserStore(state => state.user);

  // Only the fetched value is state. The stored user is derived, so nothing
  // here sets state during an effect just to mirror what is already known.
  const [fetchedRole, setFetchedRole] = useState<string | null | undefined>(
    undefined
  );

  const needsFetch = !storedUser;

  useEffect(() => {
    if (!needsFetch) return;

    let cancelled = false;

    fetch('/api/auth/me')
      .then(response => (response.ok ? response.json() : null))
      .then(body => {
        if (!cancelled) setFetchedRole(body?.data?.role ?? null);
      })
      .catch(() => {
        // Not signed in, or offline. Either way: no capabilities, and the
        // server would refuse anyway.
        if (!cancelled) setFetchedRole(null);
      });

    return () => {
      cancelled = true;
    };
  }, [needsFetch]);

  const role = storedUser?.role ?? fetchedRole ?? null;
  const isLoading = needsFetch && fetchedRole === undefined;

  const capabilities = capabilitiesFor(
    role as Parameters<typeof capabilitiesFor>[0]
  );

  return {
    isLoading,
    capabilities,
    can: (capability: Capability) => capabilities.includes(capability),
  };
}
