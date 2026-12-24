'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { useUserStore } from '@/stores/user-store';

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const { initializeAuth, checkSession } = useUserStore();
  const pathname = usePathname();
  const loaded = useRef(false);

  // On every page, not only the first: an account disabled while someone is
  // signed in should end at their next click, not at their next reload.
  useEffect(() => {
    if (loaded.current) {
      checkSession();
    } else {
      loaded.current = true;
      initializeAuth();
    }
  }, [pathname, initializeAuth, checkSession]);

  return <>{children}</>;
}
