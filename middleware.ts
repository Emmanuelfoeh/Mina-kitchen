import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { jwtVerify, type JWTPayload } from 'jose';

import { isUnlaunchedApi } from '@/lib/launch';
import { isVendorAdminRole } from '@/lib/permissions';
import {
  isMarketingHost,
  isPlatformHost,
  isPlatformPath,
  marketingHostAllows,
  platformHostAllows,
} from '@/lib/platform-host';

/**
 * Edge-safe JWT verification for coarse, page-level route gating.
 *
 * This does NOT touch the database (middleware runs on the Edge runtime).
 * It only validates the token signature and reads the role claim. The real
 * per-vendor data authorization is enforced in the API layer by
 * `getAuthUser`, which additionally binds the user to the request's vendor.
 * Fails closed: a missing/weak secret or invalid token yields null (denied).
 */
async function verifyToken(token: string): Promise<JWTPayload | null> {
  const secretStr = process.env.JWT_SECRET;
  if (!secretStr || secretStr.length < 32) {
    return null;
  }
  try {
    const secret = new TextEncoder().encode(secretStr);
    const { payload } = await jwtVerify(token, secret);
    return payload;
  } catch {
    return null;
  }
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const hostname = request.headers.get('host') || '';

  // An API that is switched off does not exist, whoever asks. Its pages answer
  // for themselves, in `launchLayout`, so they keep the site around them.
  if (isUnlaunchedApi(pathname)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  // Skip middleware for static files, health checks, and Next.js internals
  if (
    pathname.startsWith('/_next') ||
    pathname.startsWith('/api/health') ||
    pathname.startsWith('/static') ||
    pathname.match(/\.(jpg|jpeg|png|gif|svg|ico|css|js|woff|woff2|ttf|eot)$/)
  ) {
    return NextResponse.next();
  }

  // The platform plane lives on its own host, and the two never share a URL
  // space. On `admin.` the vendor product does not exist; on a vendor host the
  // platform product does not exist. Enforced here rather than by
  // authorization alone, so a leaked platform-admin session on a vendor's
  // domain still cannot reach anything.
  const onPlatformHost = isPlatformHost(hostname);

  if (onPlatformHost) {
    if (!platformHostAllows(pathname)) {
      const url = request.nextUrl.clone();
      url.pathname = '/platform';
      return NextResponse.redirect(url);
    }

    if (isPlatformPath(pathname) && pathname !== '/platform/login') {
      const token = request.cookies.get('auth-token')?.value;
      const payload = token ? await verifyToken(token) : null;

      if (payload?.role !== 'PLATFORM_ADMIN') {
        const url = request.nextUrl.clone();
        url.pathname = '/platform/login';
        url.searchParams.set('redirect', pathname);
        return NextResponse.redirect(url);
      }
    }
  } else if (
    isPlatformPath(pathname) ||
    pathname.startsWith('/api/platform/')
  ) {
    // The platform plane is not reachable from a vendor's domain, whoever is
    // holding the session.
    return new NextResponse('Not found', { status: 404 });
  }

  // The marketing host sells the platform and serves no restaurant. `/` is the
  // pitch, rewritten rather than duplicated so there is one copy of that page.
  const onMarketingHost = !onPlatformHost && isMarketingHost(hostname);

  if (onMarketingHost) {
    if (!marketingHostAllows(pathname)) {
      const url = request.nextUrl.clone();
      url.pathname = '/';
      return NextResponse.redirect(url);
    }

    if (pathname === '/' || pathname === '/for-restaurants') {
      const url = request.nextUrl.clone();
      url.pathname = '/for-restaurants';

      const headers = new Headers(request.headers);
      headers.set('x-platform-marketing', '1');
      headers.set('x-vendor-hostname', hostname);

      const nonce = crypto.randomUUID().replace(/-/g, '');
      headers.set('x-nonce', nonce);

      const rewritten = NextResponse.rewrite(url, { request: { headers } });
      applySecurityHeaders(rewritten, nonce);
      return rewritten;
    }
  }

  // Extract subdomain or detect custom domain
  const host = hostname.split(':')[0];
  let subdomain = 'default';

  // For localhost development
  if (host === 'localhost' || host === '127.0.0.1') {
    subdomain = 'default';
  } else {
    // Check if it's a custom domain (resolved to a vendor in the API layer).
    // For now, extract subdomain from format: subdomain.domain.tld
    const parts = host.split('.');
    if (parts.length > 2) {
      subdomain = parts[0];
    }
  }

  // Server-side gate for the vendor admin. The login page is exempt so an
  // unauthenticated user can reach it. This is deliberately coarse — which
  // *parts* of the admin a role may use is decided per capability in the API
  // layer, not here, because middleware runs on the Edge and must not query
  // the database.
  if (
    !onPlatformHost &&
    pathname.startsWith('/admin') &&
    pathname !== '/admin/login'
  ) {
    const token = request.cookies.get('auth-token')?.value;
    const payload = token ? await verifyToken(token) : null;

    if (!isVendorAdminRole((payload?.role as string | undefined) ?? null)) {
      const url = request.nextUrl.clone();
      url.pathname = '/admin/login';
      url.searchParams.set('redirect', pathname);
      return NextResponse.redirect(url);
    }
  }

  // Clone the request headers and add vendor context for downstream handlers
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-vendor-subdomain', subdomain);
  requestHeaders.set('x-vendor-hostname', hostname);
  if (onPlatformHost) requestHeaders.set('x-platform-host', '1');
  // No restaurant is being served here. Without this the apex would resolve
  // the `default` vendor and the marketing pages would quietly wear one
  // restaurant's branding.
  if (onMarketingHost) requestHeaders.set('x-platform-marketing', '1');

  // A fresh nonce per response, read by the layout so its inline scripts are
  // the only ones the browser will execute.
  const nonce = crypto.randomUUID().replace(/-/g, '');
  requestHeaders.set('x-nonce', nonce);

  // Create response with modified headers
  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });

  // Also set as response header for client-side access if needed
  response.headers.set('x-vendor-subdomain', subdomain);

  applySecurityHeaders(response, nonce);

  return response;
}

/**
 * Content-Security-Policy and HSTS.
 *
 * Set here rather than in next.config.ts because the policy carries a
 * per-response nonce. `next.config.ts` headers are static, so a nonce-based
 * CSP is not expressible there.
 *
 * Rolled out in Report-Only first: the layout ships two inline `ld+json`
 * blocks and an inline analytics snippet, and Next itself inlines bootstrap
 * script. Watch the reports, then flip CSP_ENFORCE to move to enforcing.
 */
function applySecurityHeaders(response: NextResponse, nonce: string): void {
  const isDev = process.env.NODE_ENV !== 'production';

  const csp = [
    "default-src 'self'",
    // `strict-dynamic` lets the nonced bootstrap load Next's own chunks, so
    // the policy does not need a host allowlist for first-party scripts.
    // Dev needs 'unsafe-eval' for React Refresh.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' https: ${
      isDev ? "'unsafe-eval'" : ''
    }`.trim(),
    // Tailwind and the vendor theming write inline styles at runtime.
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    // Remote images are already constrained by next.config.ts remotePatterns.
    "img-src 'self' data: blob: https:",
    "connect-src 'self' https://*.ingest.sentry.io https://www.google-analytics.com",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
    'upgrade-insecure-requests',
  ].join('; ');

  const enforce = process.env.CSP_ENFORCE === 'true';
  response.headers.set(
    enforce ? 'Content-Security-Policy' : 'Content-Security-Policy-Report-Only',
    csp
  );

  // Only meaningful over HTTPS, and dangerous to pin against localhost.
  if (!isDev) {
    response.headers.set(
      'Strict-Transport-Security',
      'max-age=63072000; includeSubDomains; preload'
    );
  }

  response.headers.set(
    'Permissions-Policy',
    'camera=(), microphone=(), geolocation=(), payment=()'
  );
}

// Configure which routes the middleware should run on
export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - public folder
     */
    '/((?!_next/static|_next/image|favicon.ico).*)',
  ],
};
