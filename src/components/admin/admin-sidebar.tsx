'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  ShoppingBag,
  BookOpen,
  Users,
  LogOut,
  Package,
  Settings,
} from 'lucide-react';
import { useCapabilities } from '@/hooks/use-capabilities';
import type { Capability } from '@/lib/permissions';
import { cn } from '@/lib/utils';

/**
 * Each destination names the capability it needs.
 *
 * The API has been capability-gated since the role split, but this list was
 * not — so floor staff saw "Settings", followed it, and landed on a page whose
 * every card 403s and renders nothing. Showing someone a door that opens onto
 * a wall is worse than not showing the door.
 *
 * This is presentation, never enforcement: the server decides, and it decides
 * again regardless of what is rendered here.
 */
const sidebarItems: Array<{
  title: string;
  href: string;
  icon: typeof LayoutDashboard;
  capability: Capability;
  badge?: string;
}> = [
  {
    title: 'Dashboard',
    href: '/admin',
    icon: LayoutDashboard,
    capability: 'orders:read',
  },
  {
    title: 'Live Orders',
    href: '/admin/orders',
    icon: ShoppingBag,
    capability: 'orders:read',
  },
  {
    title: 'Menu Management',
    href: '/admin/menu',
    icon: BookOpen,
    capability: 'menu:read',
  },
  {
    title: 'Package Management',
    href: '/admin/packages',
    icon: Package,
    capability: 'packages:read',
  },
  {
    title: 'Customers',
    href: '/admin/customers',
    icon: Users,
    capability: 'customers:read',
  },
  {
    title: 'Settings',
    href: '/admin/settings',
    icon: Settings,
    capability: 'settings:write',
  },
];

export function AdminSidebar({ className }: { className?: string }) {
  const pathname = usePathname();
  const router = useRouter();

  const { can, isLoading } = useCapabilities();

  // Rendered optimistically while the role is still loading: a sidebar that
  // pops items in a moment after paint reads as broken.
  const items = isLoading
    ? sidebarItems
    : sidebarItems.filter(item => can(item.capability));

  // No link to the platform plane. It lives on its own host now, so a relative
  // href from here would 404 — and a cross-host link would put the two planes
  // back in one navigation, which is the confusion the split removed.

  const handleLogout = () => {
    // Clear admin token
    document.cookie =
      'admin-token=; path=/; expires=Thu, 01 Jan 1970 00:00:01 GMT';
    // Redirect to admin login
    router.push('/admin/login');
  };

  return (
    <div
      className={cn(
        'fixed top-0 left-0 flex h-screen w-64 flex-col border-r border-gray-100 bg-white',
        className
      )}
    >
      <div className="p-6">
        <div className="mb-8 flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-orange-500 font-bold text-white">
            AE
          </div>
          <div>
            <h1 className="text-lg leading-none font-bold">Mina’s Kitchen</h1>
            <span className="text-muted-foreground text-xs">Admin Panel</span>
          </div>
        </div>

        <nav className="space-y-1">
          {items.map(item => {
            const isActive = pathname === item.href;
            const Icon = item.icon;

            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  'flex items-center gap-3 rounded-lg px-4 py-3 text-sm font-medium transition-colors hover:bg-orange-50 hover:text-orange-600',
                  isActive ? 'bg-orange-50 text-orange-600' : 'text-gray-600'
                )}
              >
                <Icon className="h-5 w-5" />
                <span className="flex-1">{item.title}</span>
                {item.badge && (
                  <span className="rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                    {item.badge}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="mt-auto space-y-2 border-t border-gray-100 p-6">
        <button
          onClick={handleLogout}
          className="flex w-full items-center gap-3 rounded-lg border border-gray-200 px-4 py-3 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50"
        >
          <LogOut className="h-5 w-5" />
          Log Out
        </button>
      </div>
    </div>
  );
}
