'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import * as Dialog from '@radix-ui/react-dialog';
import { ExternalLink, LogOut, MoreHorizontal, X } from 'lucide-react';

import { adminNavItems, isAdminNavActive } from '@/components/admin/admin-nav';
import { useAdminSignOut } from '@/hooks/use-admin-sign-out';
import { useCapabilities } from '@/hooks/use-capabilities';
import { cn } from '@/lib/utils';

/**
 * The vendor admin's navigation on a phone.
 *
 * Before this there was none. The sidebar is `hidden md:flex` and nothing sat
 * behind it — under 768px the admin rendered its pages with no way to reach
 * any other one. A phone propped behind a service counter is where a
 * restaurant actually runs its orders, so that was not a rough edge on a
 * secondary surface; it was the primary one.
 *
 * A bottom bar rather than a drawer: the destinations are few, they are
 * switched between constantly during service, and a thumb reaches the bottom
 * of a phone without regripping. Four plus "More" is the ceiling — a fifth
 * pushes the targets under the 44px floor on a small device.
 */
export function AdminMobileNav() {
  const pathname = usePathname();
  const { can, isLoading } = useCapabilities();
  const { signOut, isSigningOut } = useAdminSignOut();
  const [moreOpen, setMoreOpen] = useState(false);

  const permitted = isLoading
    ? adminNavItems
    : adminNavItems.filter(item => can(item.capability));

  const primary = permitted.filter(item => item.primary).slice(0, 4);
  const overflow = permitted.filter(item => !primary.includes(item));

  return (
    <Dialog.Root open={moreOpen} onOpenChange={setMoreOpen}>
      <nav
        aria-label="Admin sections"
        className="bg-sidebar border-sidebar-border fixed inset-x-0 bottom-0 z-40 flex border-t pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {primary.map(item => {
          const isActive = isAdminNavActive(item.href, pathname);
          const Icon = item.icon;

          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? 'page' : undefined}
              className={cn(
                'flex min-h-14 flex-1 flex-col items-center justify-center gap-1 px-1 py-2 text-[11px] font-medium transition-colors',
                isActive ? 'text-brand' : 'text-muted-foreground'
              )}
            >
              <Icon className="size-5 shrink-0" aria-hidden="true" />
              {item.shortTitle}
            </Link>
          );
        })}

        <Dialog.Trigger
          className={cn(
            'flex min-h-14 flex-1 flex-col items-center justify-center gap-1 px-1 py-2 text-[11px] font-medium transition-colors',
            moreOpen ? 'text-brand' : 'text-muted-foreground'
          )}
        >
          <MoreHorizontal className="size-5 shrink-0" aria-hidden="true" />
          More
        </Dialog.Trigger>
      </nav>

      <Dialog.Portal>
        <Dialog.Overlay className="data-[state=open]:animate-in data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-black/50 md:hidden" />
        <Dialog.Content className="bg-background data-[state=open]:animate-in data-[state=open]:slide-in-from-bottom fixed inset-x-0 bottom-0 z-50 rounded-t-2xl border-t pb-[env(safe-area-inset-bottom)] shadow-lg md:hidden">
          <div className="flex items-center justify-between px-4 pt-4 pb-2">
            <Dialog.Title className="text-base font-semibold">
              More
            </Dialog.Title>
            <Dialog.Close className="text-muted-foreground hover:bg-muted flex size-9 items-center justify-center rounded-lg">
              <X className="size-5" aria-hidden="true" />
              <span className="sr-only">Close</span>
            </Dialog.Close>
          </div>

          <div className="flex flex-col px-2 pb-3">
            {overflow.map(item => {
              const Icon = item.icon;
              const isActive = isAdminNavActive(item.href, pathname);

              return (
                <Dialog.Close key={item.href} asChild>
                  <Link
                    href={item.href}
                    className={cn(
                      'flex min-h-12 items-center gap-3 rounded-lg px-3 text-sm font-medium',
                      isActive
                        ? 'bg-brand-subtle text-brand'
                        : 'text-foreground'
                    )}
                  >
                    <Icon className="size-5 shrink-0" aria-hidden="true" />
                    {item.title}
                  </Link>
                </Dialog.Close>
              );
            })}

            <Dialog.Close asChild>
              <Link
                href="/"
                className="text-foreground flex min-h-12 items-center gap-3 rounded-lg px-3 text-sm font-medium"
              >
                <ExternalLink className="size-5 shrink-0" aria-hidden="true" />
                View store
              </Link>
            </Dialog.Close>

            <button
              type="button"
              onClick={signOut}
              disabled={isSigningOut}
              className="text-foreground flex min-h-12 items-center gap-3 rounded-lg px-3 text-sm font-medium disabled:opacity-60"
            >
              <LogOut className="size-5 shrink-0" aria-hidden="true" />
              {isSigningOut ? 'Signing out…' : 'Sign out'}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
