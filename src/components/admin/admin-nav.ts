import {
  BookOpen,
  LayoutDashboard,
  Package,
  Settings,
  ShoppingBag,
  Users,
  type LucideIcon,
} from 'lucide-react';

import type { LaunchFeature } from '@/lib/launch';
import type { Capability } from '@/lib/permissions';

/**
 * The vendor admin's destinations, in one list.
 *
 * Shared by the desktop sidebar and the mobile bar so the two cannot drift —
 * a destination that exists on one and not the other is the kind of thing
 * nobody notices until a member of floor staff cannot find the page they were
 * told to use.
 *
 * Each entry names the capability it needs. This is **presentation only**: the
 * server decides, and decides again regardless of what was rendered. It exists
 * so staff are not shown a door that opens onto a 403.
 */
export interface AdminNavItem {
  title: string;
  /** Shorter label for the mobile bar, where ~64px is the budget. */
  shortTitle: string;
  href: string;
  icon: LucideIcon;
  capability: Capability;
  /** Hidden until this is switched on for the platform. */
  launch?: LaunchFeature;
  /**
   * Whether this belongs in the mobile bottom bar. Four plus "More" is the
   * limit before the targets drop under 44px on a small phone.
   */
  primary: boolean;
}

export const adminNavItems: AdminNavItem[] = [
  {
    title: 'Dashboard',
    shortTitle: 'Today',
    href: '/admin',
    icon: LayoutDashboard,
    capability: 'orders:read',
    primary: true,
  },
  {
    title: 'Live orders',
    shortTitle: 'Orders',
    href: '/admin/orders',
    icon: ShoppingBag,
    capability: 'orders:read',
    primary: true,
  },
  {
    title: 'Menu',
    shortTitle: 'Menu',
    href: '/admin/menu',
    icon: BookOpen,
    capability: 'menu:read',
    primary: true,
  },
  {
    title: 'Packages',
    shortTitle: 'Packages',
    href: '/admin/packages',
    icon: Package,
    capability: 'packages:read',
    launch: 'packages',
    primary: false,
  },
  {
    title: 'Customers',
    shortTitle: 'People',
    href: '/admin/customers',
    icon: Users,
    capability: 'customers:read',
    primary: true,
  },
  {
    title: 'Settings',
    shortTitle: 'Settings',
    href: '/admin/settings',
    icon: Settings,
    capability: 'settings:write',
    primary: false,
  },
];

/**
 * Whether `href` is the destination `pathname` is currently inside.
 *
 * `/admin` is matched exactly. Everything else matches its subtree, so
 * `/admin/menu/new` still highlights Menu — previously only an exact match
 * counted, and every create or edit page rendered a sidebar with nothing
 * selected.
 */
export function isAdminNavActive(href: string, pathname: string | null) {
  if (!pathname) return false;
  if (href === '/admin') return pathname === '/admin';
  return pathname === href || pathname.startsWith(`${href}/`);
}
