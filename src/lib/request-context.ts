import { NextResponse, type NextRequest } from 'next/server';

import type { UserRole } from '@prisma/client';

import type { AuditActor } from '@/lib/audit';
import { getAuthUser, resolveRequestVendor, type AuthUser } from '@/lib/auth';
import { forVendor, type ScopedDb } from '@/lib/db-scoped';
import { PlanLimitError } from '@/lib/plan-limits';
import {
  can,
  canAll,
  capabilitiesFor,
  type Capability,
} from '@/lib/permissions';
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
 * export const GET = withVendor({ role: 'VENDOR_OWNER' }, async (request, { db }) => {
 *   const items = await db.menuItem.findMany();   // scoped, by construction
 *   return NextResponse.json({ items });
 * });
 * ```
 *
 * It fails closed on: an unresolvable host, a vendor closed on this surface, a
 * missing or mismatched token, an insufficient role or capability — and turns
 * a `PlanLimitError` thrown by the handler into a 402 that names the limit.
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
  /**
   * What this user may do, for the finer checks a route makes on its own — a
   * menu PATCH takes `status` from anyone with `menu:availability`, but the
   * rest of the fields only from `menu:write`.
   */
  can: (capability: Capability) => boolean;
  capabilities: readonly Capability[];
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
   * What the route needs the caller to be able to do. Prefer this to `role`:
   * it records why the route is guarded, and it survives a role being added or
   * re-scoped without every handler needing an edit. Passing one implies
   * authentication and the `admin` surface.
   */
  capability?: Capability | readonly Capability[];
  /**
   * Required role, for the rare gate that is about identity rather than
   * permission. Higher roles satisfy lower ones.
   */
  role?: UserRole;
  /**
   * `required` — 401 without a valid token.
   * `optional` — resolve the user if there is one, otherwise carry on.
   * `none` — do not look. The default when no `role` is given.
   */
  auth?: 'required' | 'optional' | 'none';
}

/** Methods that cannot change anything. */
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function json(body: unknown, status: number): Response {
  return NextResponse.json(body, { status });
}

/**
 * Seniority, used only by the `role` option. It exists so `role:
 * 'VENDOR_STAFF'` reads as "staff or above" rather than "staff exactly",
 * which is never what a route means.
 */
const ROLE_RANK: Record<UserRole, number> = {
  CUSTOMER: 0,
  VENDOR_STAFF: 1,
  VENDOR_OWNER: 2,
  PLATFORM_ADMIN: 3,
};

function satisfiesRole(role: UserRole, required: UserRole): boolean {
  // A customer gate is about being a diner, not about seniority — a vendor
  // owner is not a customer of their own store.
  if (required === 'CUSTOMER') return role === 'CUSTOMER';
  return ROLE_RANK[role] >= ROLE_RANK[required];
}

type Wrapped<T> = (request: NextRequest, routeContext: T) => Promise<Response>;

// Overloads rather than a conditional return type: a dynamic route supplies
// `T` explicitly (`withVendor<{ params: … }>`), and TypeScript then falls back
// to the *default* for any remaining parameter instead of inferring it — which
// collapsed the options type and made `user` nullable on routes that had
// already required one.
export function withVendor<T = unknown>(
  options: WithVendorOptions & {
    capability: Capability | readonly Capability[];
  },
  handler: (
    request: NextRequest,
    context: AuthedVendorContext,
    routeContext: T
  ) => Promise<Response>
): Wrapped<T>;
export function withVendor<T = unknown>(
  options: WithVendorOptions & { role: UserRole },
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
  const required: readonly Capability[] = !options.capability
    ? []
    : Array.isArray(options.capability)
      ? options.capability
      : [options.capability as Capability];

  const isPrivileged =
    required.length > 0 ||
    options.role === 'VENDOR_STAFF' ||
    options.role === 'VENDOR_OWNER' ||
    options.role === 'PLATFORM_ADMIN';

  const surface: VendorSurface =
    options.surface ?? (isPrivileged ? 'admin' : 'storefront');
  const auth =
    options.auth ?? (options.role || required.length ? 'required' : 'none');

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

      // A support session is read-only unless the admin explicitly asked
      // otherwise. Looking at a vendor's orders must not become changing them
      // by a misclick.
      if (
        user?.impersonation &&
        !user.impersonation.write &&
        !SAFE_METHODS.has(request.method)
      ) {
        return json(
          {
            error:
              'This is a read-only support session. Restart it with write access to make changes.',
            reason: 'impersonation_read_only',
          },
          403
        );
      }

      if (required.length && !canAll(user?.role, required)) {
        // Naming the missing capability turns an opaque 403 into something the
        // vendor can act on — "ask your owner" rather than "it is broken".
        return json(
          {
            error: 'Insufficient permissions',
            required,
            missing: required.filter(
              capability => !can(user?.role, capability)
            ),
          },
          403
        );
      }
    }

    const context: VendorRequestContext = {
      vendor,
      user,
      db: forVendor(vendor.id),
      // The audit actor is the *real* person. During a support session that is
      // the platform admin, never the vendor whose screen they are on — which
      // is the entire reason "view as vendor" is safe to offer.
      actor: user
        ? user.impersonation
          ? {
              id: user.impersonation.actorId,
              email: user.impersonation.actorEmail,
              role: 'PLATFORM_ADMIN' as const,
              impersonating: true,
              impersonatedUserId: user.id,
            }
          : { id: user.id, email: user.email, role: user.role }
        : null,
      can: (capability: Capability) => can(user?.role, capability),
      capabilities: capabilitiesFor(user?.role),
    };

    try {
      return await handler(
        request,
        context as AuthedVendorContext,
        routeContext
      );
    } catch (error) {
      // 402 Payment Required, carrying the numbers — so the client can say
      // "you have 50 of 50 menu items, Professional allows 250" rather than
      // "something went wrong". Handlers just call `assertWithinPlan` and get
      // on with the write.
      if (error instanceof PlanLimitError) {
        return json(
          {
            error: error.message,
            reason: 'plan_limit',
            ...error.detail,
          },
          402
        );
      }
      throw error;
    }
  };
}
