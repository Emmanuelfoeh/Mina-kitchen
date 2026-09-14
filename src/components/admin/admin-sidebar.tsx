'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ExternalLink, LogOut } from 'lucide-react';

import { AdminIdentity } from '@/components/admin/admin-identity';
import { adminNavItems, isAdminNavActive } from '@/components/admin/admin-nav';
import { useAdminSignOut } from '@/hooks/use-admin-sign-out';
import { useCapabilities } from '@/hooks/use-capabilities';
import { cn } from '@/lib/utils';

/**
 * The desktop sidebar.
 *
 * Destinations are capability-gated (see `admin-nav.ts`): floor staff used to
 * see "Settings", follow it, and land on a page whose every card 403s.
 *
 * There is deliberately no link to the platform plane. It lives on its own
 * host, so a relative href from here would 404 — and a cross-host one would
 * put the two planes back in one navigation.
 */
export function AdminSidebar({ className }: { className?: string }) {
  const pathname = usePathname();
  const { can, isLoading } = useCapabilities();
  const { signOut, isSigningOut } = useAdminSignOut();

  // Rendered optimistically while the role is still loading: a sidebar that
  // pops items in a moment after paint reads as broken.
  const items = isLoading
    ? adminNavItems
    : adminNavItems.filter(item => can(item.capability));

  return (
    <div
      className={cn(
        'bg-sidebar border-sidebar-border fixed top-0 left-0 flex h-screen w-64 flex-col border-r',
        className
      )}
    >
      <div className="border-sidebar-border/60 border-b p-4">
        <AdminIdentity />
      </div>

      <nav className="flex flex-1 flex-col gap-0.5 p-3">
        {items.map(item => {
          const isActive = isAdminNavActive(item.href, pathname);
          const Icon = item.icon;

          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? 'page' : undefined}
              className={cn(
                'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
                isActive
                  ? 'bg-brand-subtle text-brand'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              )}
            >
              <Icon className="size-[18px] shrink-0" aria-hidden="true" />
              <span className="flex-1">{item.title}</span>
            </Link>
          );
        })}
      </nav>

      <div className="border-sidebar-border/60 space-y-1 border-t p-3">
        <Link
          href="/"
          className="text-muted-foreground hover:bg-muted hover:text-foreground flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors"
        >
          <ExternalLink className="size-[18px] shrink-0" aria-hidden="true" />
          View store
        </Link>
        <button
          type="button"
          onClick={signOut}
          disabled={isSigningOut}
          className="text-muted-foreground hover:bg-muted hover:text-foreground flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors disabled:opacity-60"
        >
          <LogOut className="size-[18px] shrink-0" aria-hidden="true" />
          {isSigningOut ? 'Signing out…' : 'Sign out'}
        </button>
      </div>
    </div>
  );
}
