import { jwtVerify } from 'jose';
import { NextRequest } from 'next/server';
import type { UserRole } from '@prisma/client';
import { isVendorAdminRole } from '@/lib/permissions';
import type { Vendor } from '@/types';
import { db } from '@/lib/db';
import {
  IMPERSONATION_COOKIE,
  readImpersonationToken,
} from '@/lib/impersonation';
import { isPlatformHost } from '@/lib/platform-host';
import { getVendorFromHostname } from '@/lib/vendor';
import { canServe, surfaceForRole } from '@/lib/vendor-access';

/**
 * Returns the signing secret as bytes, failing closed if it is missing or weak.
 * Never falls back to a hardcoded default — an unset secret must break auth,
 * not silently accept forgeable tokens.
 */
export function getJwtSecret(): Uint8Array {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error(
      'JWT_SECRET environment variable must be set and at least 32 characters'
    );
  }
  return new TextEncoder().encode(secret);
}

/**
 * bcrypt work factor for every password hash in the app.
 *
 * 12 is comfortably above the practical attack threshold while staying under
 * ~250ms per hash. Higher factors block the event loop long enough that
 * concurrent signups queue behind each other and become a cheap DoS lever.
 */
export const BCRYPT_COST = 12;

/** Present only when a platform admin is viewing as this vendor. */
export interface ImpersonationContext {
  /** The real person. Never the account being viewed. */
  actorId: string;
  actorEmail: string;
  /** Whether they explicitly asked to be able to write. */
  write: boolean;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  vendorId: string;
  /** Set when this request is a support session, not the user themselves. */
  impersonation?: ImpersonationContext;
}

/**
 * Resolve the vendor for the current request from the hostname headers set by
 * middleware (falling back to the raw Host header).
 *
 * Exported because it is the one resolver: `getCurrentVendor()` in
 * `vendor-context.ts` and `withVendor()` in `request-context.ts` both go
 * through here. They used to resolve independently, and only one of them
 * checked the vendor's status — so whether suspending a vendor actually
 * stopped it depended on which helper a given handler had reached for.
 */
export async function resolveRequestVendor(
  request: NextRequest
): Promise<Vendor | null> {
  const hostname =
    request.headers.get('x-vendor-hostname') ||
    request.headers.get('host') ||
    '';
  // The console belongs to no restaurant. Read as an ordinary address, one like
  // `ouradmin.com` would resolve to the default store.
  if (!hostname || isPlatformHost(hostname)) return null;
  return getVendorFromHostname(hostname);
}

/**
 * Resolve and validate the authenticated user for a request.
 *
 * Authentication is vendor-bound: a token issued on one vendor cannot be
 * replayed against another. PLATFORM_ADMIN is the only role allowed to operate
 * across vendors (it manages the platform), so it is exempt from the binding.
 */
export async function getAuthUser(
  request: NextRequest
): Promise<AuthUser | null> {
  try {
    // A support session takes precedence: a platform admin viewing a vendor is
    // holding both cookies, and the impersonation one is the narrower grant.
    const impersonated = await resolveImpersonation(request);
    if (impersonated) return impersonated;

    // Get token from cookie or Authorization header
    const token =
      request.cookies.get('auth-token')?.value ||
      request.headers.get('Authorization')?.replace('Bearer ', '');

    if (!token) {
      return null;
    }

    // Verify token using jose (Edge Runtime compatible)
    const { payload } = await jwtVerify(token, getJwtSecret());

    // Get user from database
    const record = await db.user.findUnique({
      where: { id: payload.userId as string },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        vendorId: true,
        passwordChangedAt: true,
        disabledAt: true,
      },
    });

    if (!record) {
      return null;
    }

    const { passwordChangedAt, disabledAt, ...user } = record;

    // Read on every request, so switching an account off ends the sessions it
    // already has instead of waiting for them to expire.
    if (disabledAt) {
      return null;
    }

    // A token minted before the password changed is dead, so changing a
    // password ends other sessions instead of leaving them valid until expiry.
    // Both sides are compared at whole-second resolution because `iat` is in
    // seconds — the token issued by the password change itself must survive.
    if (passwordChangedAt && typeof payload.iat === 'number') {
      const changedAtSeconds = Math.floor(passwordChangedAt.getTime() / 1000);
      if (payload.iat < changedAtSeconds) {
        return null;
      }
    }

    // PLATFORM_ADMIN operates across all vendors and is not vendor-bound.
    if (user.role === 'PLATFORM_ADMIN') {
      return user;
    }

    // The token must have been issued for this user's vendor.
    const tokenVendorId = payload.vendorId as string | undefined;
    if (!tokenVendorId || tokenVendorId !== user.vendorId) {
      return null;
    }

    // The user may only act on the vendor the request was made against.
    // Fail closed if the current vendor cannot be resolved or does not match.
    const vendor = await resolveRequestVendor(request);
    if (!vendor || vendor.id !== user.vendorId) {
      return null;
    }

    // And the vendor must still be open on the surface this role uses. This
    // check is the reason suspension now means something: previously the
    // status was consulted only by `getCurrentVendor()`, so a handler that
    // authenticated but never asked for the vendor id kept serving a suspended
    // store. A diner is turned away when the storefront closes; the vendor's
    // own admin stays reachable until the account is cancelled, so they can
    // still act on whatever caused the suspension.
    if (!canServe(vendor, surfaceForRole(user.role))) {
      return null;
    }

    return user;
  } catch (error) {
    console.error('Auth error:', error);
    return null;
  }
}

/**
 * Resolve a support session.
 *
 * The impersonated user is loaded and returned as themselves — so a vendor's
 * own handlers need no special case — but carrying the real actor, which is
 * what every audit row then names.
 */
async function resolveImpersonation(
  request: NextRequest
): Promise<AuthUser | null> {
  const claims = await readImpersonationToken(
    request.cookies.get(IMPERSONATION_COOKIE)?.value
  );
  if (!claims) return null;

  const [subject, actor] = await Promise.all([
    db.user.findFirst({
      where: { id: claims.subjectUserId, disabledAt: null },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        vendorId: true,
      },
    }),
    db.user.findFirst({
      where: { id: claims.actorId, role: 'PLATFORM_ADMIN', disabledAt: null },
      select: { id: true },
    }),
  ]);

  // The person really there must still be an operator.
  if (!actor) return null;

  // The token names a vendor; the user must still belong to it. A vendor
  // deleted or a user moved since the token was minted ends the session.
  if (!subject || subject.vendorId !== claims.vendorId) return null;

  const vendor = await resolveRequestVendor(request);
  if (!vendor || vendor.id !== subject.vendorId) return null;
  if (!canServe(vendor, surfaceForRole(subject.role))) return null;

  return {
    ...subject,
    impersonation: {
      actorId: claims.actorId,
      actorEmail: claims.actorEmail,
      write: claims.write,
    },
  };
}

function unauthorized() {
  return new Response(JSON.stringify({ error: 'Authentication required' }), {
    status: 401,
    headers: { 'Content-Type': 'application/json' },
  });
}

function forbidden(message: string) {
  return new Response(JSON.stringify({ error: message }), {
    status: 403,
    headers: { 'Content-Type': 'application/json' },
  });
}

export function requireAuth<T = unknown>(
  handler: (
    request: NextRequest,
    user: AuthUser,
    context?: T
  ) => Promise<Response>
) {
  return async (request: NextRequest, context?: T) => {
    const user = await getAuthUser(request);

    if (!user) {
      return unauthorized();
    }

    return handler(request, user, context);
  };
}

/**
 * Require a role that belongs in the vendor admin — staff, owner or platform
 * admin.
 *
 * This is the coarse gate, kept for the handful of routes that are not
 * vendor-scoped data (image upload, dev seeding). Anything touching vendor
 * data should use `withVendor({ capability })` instead, which says what the
 * route needs rather than who is allowed to knock.
 */
export function requireAdmin<T = unknown>(
  handler: (
    request: NextRequest,
    user: AuthUser,
    context?: T
  ) => Promise<Response>
) {
  return async (request: NextRequest, context?: T) => {
    const user = await getAuthUser(request);

    if (!user) {
      return unauthorized();
    }

    if (!isVendorAdminRole(user.role)) {
      return forbidden('Admin access required');
    }

    return handler(request, user, context);
  };
}

/**
 * Require a platform admin. Use for cross-vendor management endpoints, which
 * are deliberately a different door from the vendor admin.
 */
export function requirePlatformAdmin<T = unknown>(
  handler: (
    request: NextRequest,
    user: AuthUser,
    context?: T
  ) => Promise<Response>
) {
  return async (request: NextRequest, context?: T) => {
    const user = await getAuthUser(request);

    if (!user) {
      return unauthorized();
    }

    if (user.role !== 'PLATFORM_ADMIN') {
      return forbidden('Super admin access required');
    }

    return handler(request, user, context);
  };
}
