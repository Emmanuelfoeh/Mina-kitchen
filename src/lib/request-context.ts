import { NextResponse, type NextRequest } from 'next/server';

import type { AuditActor } from '@/lib/audit';
import { getAuthUser, resolveRequestVendor, type AuthUser } from '@/lib/auth';
import { forVendor, type ScopedDb } from '@/lib/db-scoped';
import {
  canServe,
  vendorAccess,
  type VendorSurface,
} from '@/lib/vendor-access';
import type { Vendor } from '@/types';

/**
 * One resolver that answers every question a handler has to ask before it may
 * touch data: which vendor is this, is that vendor open on this surface, who is
 * the user, may they do this, and what client is safe to hand them.
 *
 * The old shape asked those questions in pieces — `requireAdmin` for the role,
 * `getCurrentVendorId()` for the vendor, each route for the `where` clause —
 * and a handler that skipped a piece silently lost that guarantee. `withVendor`
 * makes them one step, and hands back a Prisma client already bound to the
 * vendor so the last of them cannot be skipped either.
 *
 * ```ts
 * export const GET = withVendor({ role: 'ADMIN' }, async (request, { db }) => {
 *   const items = await db.menuItem.findMany();   // scoped, by construction
 *   return NextResponse.json({ items });
 * });
 * ```
 *
 * It fails closed on: an unresolvable host, a vendor closed on this surface, a
 * missing or mismatched token, and an insufficient role.
 */

export interface VendorRequestContext {
  /** The vendor the request host resolved to. Always present. */
  vendor: Vendor;
  /** Null only when the route allows anonymous access. */
  user: AuthUser | null;
  /** A Prisma client bound to `vendor.id`. */
  db: ScopedDb;
  /** Ready to pass to `recordAudit`. Null for anonymous requests. */
  actor: AuditActor | null;
}

/** The same context on a route that has already required a user. */
export interface AuthedVendorContext extends VendorRequestContext {
  user: AuthUser;
  actor: AuditActor;
}

export interface WithVendorOptions {
  /**
   * Which audience this route belongs to. Decides whether a suspended or
   * expired vendor is still served. Defaults to `admin` when a privileged role
   * is required, `storefront` otherwise.
   */
  surface?: VendorSurface;
  /**
   * Required role. Passing one implies authentication. `SUPER_ADMIN` always
   * satisfies `ADMIN` — it is the higher privilege, and locking the platform
   * operator out of admin endpoints would be backwards.
   */
  role?: 'CUSTOMER' | 'ADMIN' | 'SUPER_ADMIN';
  /**
   * `required` — 401 without a valid token.
   * `optional` — resolve the user if there is one, otherwise carry on.
   * `none` — do not look. The default when no `role` is given.
   */
  auth?: 'required' | 'optional' | 'none';
}

function json(body: unknown, status: number): Response {
  return NextResponse.json(body, { status });
}

/** Whether `role` satisfies `required`, accounting for SUPER_ADMIN's reach. */
function satisfiesRole(
  role: string,
  required: NonNullable<WithVendorOptions['role']>
): boolean {
  if (role === required) return true;
  if (required === 'ADMIN') return role === 'SUPER_ADMIN';
  return false;
}

type Wrapped<T> = (request: NextRequest, routeContext: T) => Promise<Response>;

// Overloads rather than a conditional return type: a dynamic route supplies
// `T` explicitly (`withVendor<{ params: … }>`), and TypeScript then falls back
// to the *default* for any remaining parameter instead of inferring it — which
// collapsed the options type and made `user` nullable on routes that had
// already required one.
export function withVendor<T = unknown>(
  options: WithVendorOptions & { role: NonNullable<WithVendorOptions['role']> },
  handler: (
    request: NextRequest,
    context: AuthedVendorContext,
    routeContext: T
  ) => Promise<Response>
): Wrapped<T>;
export function withVendor<T = unknown>(
  options: WithVendorOptions & { auth: 'required' },
  handler: (
    request: NextRequest,
    context: AuthedVendorContext,
    routeContext: T
  ) => Promise<Response>
): Wrapped<T>;
export function withVendor<T = unknown>(
  options: WithVendorOptions,
  handler: (
    request: NextRequest,
    context: VendorRequestContext,
    routeContext: T
  ) => Promise<Response>
): Wrapped<T>;
// The implementation signature has to accept every overload's handler. It
// takes the narrower context so both shapes are assignable, and the cast at
// the call site is what the overloads above have already made safe.
export function withVendor<T = unknown>(
  options: WithVendorOptions,
  handler: (
    request: NextRequest,
    context: AuthedVendorContext,
    routeContext: T
  ) => Promise<Response>
): Wrapped<T> {
  const isPrivileged =
    options.role === 'ADMIN' || options.role === 'SUPER_ADMIN';
  const surface: VendorSurface =
    options.surface ?? (isPrivileged ? 'admin' : 'storefront');
  const auth = options.auth ?? (options.role ? 'required' : 'none');

  return async (request: NextRequest, routeContext: T) => {
    const vendor = await resolveRequestVendor(request);

    // An unknown host is not a server error and not a hint about which
    // subdomains exist. It is simply not a store.
    if (!vendor) {
      return json({ error: 'Vendor not found' }, 404);
    }

    if (!canServe(vendor, surface)) {
      const { reason } = vendorAccess(vendor);

      // A closed storefront looks like no storefront: a diner has no use for
      // the distinction, and the vendor's commercial state is not their
      // business. On the admin surface the vendor is the audience, so say what
      // happened — they are the one who has to fix it.
      return surface === 'storefront'
        ? json({ error: 'Vendor not found' }, 404)
        : json(
            {
              error: 'This account is not active',
              reason,
              status: vendor.status,
            },
            403
          );
    }

    let user: AuthUser | null = null;

    if (auth !== 'none') {
      // `getAuthUser` re-checks the vendor binding and the same access table,
      // so a token minted for another vendor, or for one that has since
      // closed, resolves to null here.
      user = await getAuthUser(request);

      if (!user && auth === 'required') {
        return json({ error: 'Authentication required' }, 401);
      }

      if (options.role && (!user || !satisfiesRole(user.role, options.role))) {
        return json({ error: 'Insufficient permissions' }, 403);
      }
    }

    const context: VendorRequestContext = {
      vendor,
      user,
      db: forVendor(vendor.id),
      actor: user ? { id: user.id, email: user.email, role: user.role } : null,
    };

    return handler(request, context as AuthedVendorContext, routeContext);
  };
}
