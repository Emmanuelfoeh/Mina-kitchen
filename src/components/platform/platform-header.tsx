'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { useLaunched } from '@/components/providers/launch-provider';
import { useUserStore } from '@/stores/user-store';

/** The console's top bar. Before signing in it has nowhere to lead to. */
export function PlatformHeader() {
  const signedIn = usePathname() !== '/platform/login';
  const domains = useLaunched('customDomains');
  const logout = useUserStore(state => state.logout);

  async function signOut() {
    await logout();
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full load, so nothing the operator was reading stays in memory
    window.location.assign('/platform/login');
  }

  return (
    <header className="border-b border-slate-200 bg-slate-900 text-white">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-6 px-6 py-3">
        {signedIn ? (
          <>
            <Link href="/platform" className="font-semibold">
              Platform
            </Link>
            <nav className="flex items-center gap-4 text-sm">
              <Link href="/platform" className="hover:underline">
                Vendors
              </Link>
              {domains && (
                <Link href="/platform/domains" className="hover:underline">
                  Domains
                </Link>
              )}
              <Link href="/platform/audit" className="hover:underline">
                Audit log
              </Link>
              <button
                type="button"
                onClick={signOut}
                className="cursor-pointer hover:underline"
              >
                Sign out
              </button>
            </nav>
          </>
        ) : (
          <span className="font-semibold">Platform</span>
        )}
      </div>
    </header>
  );
}
