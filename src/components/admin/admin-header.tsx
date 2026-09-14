'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { ExternalLink } from 'lucide-react';
import type { UserRole } from '@prisma/client';

import {
  AdminIdentity,
  vendorInitials,
} from '@/components/admin/admin-identity';
import { Button } from '@/components/ui/button';
import { useUserStore } from '@/stores/user-store';

/**
 * The admin's top bar.
 *
 * Two controls were removed rather than restyled. A search field that had no
 * state, no handler and no results page, and a notification bell whose red dot
 * was painted unconditionally into the markup — it never reflected anything,
 * so it could never stop reflecting it either. A control that looks live and
 * does nothing costs more trust than a missing one.
 *
 * (The orders page has its own search, status filter and sort selects, and
 * those are not wired either. They belong with that page's data fetching, not
 * up here.)
 *
 * On a phone this bar carries the vendor's identity, because the bottom bar
 * carries the navigation.
 */

/** What to call each role in the admin's own chrome. */
const ROLE_LABEL: Record<UserRole, string> = {
  PLATFORM_ADMIN: 'Platform admin',
  VENDOR_OWNER: 'Owner',
  VENDOR_STAFF: 'Staff',
  CUSTOMER: 'Customer',
};

export function AdminHeader() {
  const { user, isAuthenticated, initializeAuth } = useUserStore();

  useEffect(() => {
    if (!isAuthenticated) {
      initializeAuth();
    }
  }, [isAuthenticated, initializeAuth]);

  return (
    <header className="bg-background sticky top-0 z-10 flex h-14 w-full items-center justify-between gap-4 border-b px-4 md:h-15 md:px-6">
      {/* The sidebar already names the vendor from `md` up. */}
      <AdminIdentity showHost={false} className="md:hidden" />

      <div className="ml-auto flex items-center gap-3">
        <Button variant="outline" size="sm" asChild className="hidden md:flex">
          <Link href="/">
            <ExternalLink className="size-4" aria-hidden="true" />
            View store
          </Link>
        </Button>

        {user ? (
          <div className="flex items-center gap-2.5 border-l pl-3 md:pl-4">
            <div className="hidden text-right sm:block">
              <p className="text-sm leading-tight font-semibold">
                {user.name || user.email}
              </p>
              <p className="text-muted-foreground text-[11.5px] leading-tight">
                {ROLE_LABEL[user.role as UserRole] ?? 'Team'}
              </p>
            </div>
            <span
              aria-hidden="true"
              className="bg-muted text-muted-foreground flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
            >
              {vendorInitials(user.name || user.email)}
            </span>
          </div>
        ) : (
          <div
            className="bg-muted size-9 animate-pulse rounded-full"
            aria-hidden="true"
          />
        )}
      </div>
    </header>
  );
}
