import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { NextRequest } from 'next/server';

import { getAuthUser } from '@/lib/auth';
import { forVendor } from '@/lib/db-scoped';
import { can, type Capability } from '@/lib/permissions';
import { getCurrentVendor } from '@/lib/vendor-context';

/**
 * `withVendor` for a page under `/admin` that reads data on the server.
 *
 * Middleware only asks whether the visitor has some restaurant's admin role.
 * It does not ask which restaurant, so a page that reads for itself must check
 * the visitor belongs to this one, and read through a client bound to it.
 */
export async function adminPage(capability: Capability) {
  const [vendor, user] = await Promise.all([
    getCurrentVendor('admin'),
    // The page's own request; only its headers are read.
    headers().then(own =>
      getAuthUser(
        new NextRequest('http://localhost', { headers: new Headers(own) })
      )
    ),
  ]);

  if (!vendor || !user || !can(user.role, capability)) notFound();

  return { vendor, user, db: forVendor(vendor.id) };
}
