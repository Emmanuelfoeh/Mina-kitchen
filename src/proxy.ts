import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { jwtVerify } from 'jose';
import { SecurityHeaders, RateLimiter } from '@/lib/security';

const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key';

/**
 * Extract the tenant subdomain from a request hostname.
 *
 * Examples:
 * - localhost / 127.0.0.1        -> "default"
 * - minakitchen.com              -> "default"
 * - jollofhub.minakitchen.com    -> "jollofhub"
 * - jollofhub.localhost:3000     -> "jollofhub"
 */
function extractSubdomain(hostname: string): string {
  const host = hostname.split(':')[0];

  if (host === 'localhost' || host === '127.0.0.1' || host === '') {
    return 'default';
  }

  const parts = host.split('.');

  // `sub.localhost` -> ["sub", "localhost"] (common local multi-tenant setup)
  if (parts.length === 2 && parts[1] === 'localhost') {
    return parts[0];
  }

  // `sub.domain.tld` -> ["sub", "domain", "tld"]
  if (parts.length > 2) {
    return parts[0];
  }

  // Bare apex domain (e.g. `minakitchen.com`)
  return 'default';
}

/**
 * Proxy (Next.js request interceptor).
 *
 * Responsibilities:
 * 1. Tenant resolution - expose the subdomain / hostname to Server Components
 *    and Route Handlers via request headers (`x-tenant-subdomain`,
 *    `x-tenant-hostname`). `src/lib/tenant-context.ts` reads these.
 * 2. Rate limiting on sensitive endpoints.
 * 3. Authentication gate for `/admin` pages and `/api/admin` routes.
 * 4. Legacy URL redirects.
 * 5. Security headers.
 */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const hostname = request.headers.get('host') || '';

  // --- 1. Tenant resolution -------------------------------------------------
  // Clone incoming headers and attach the resolved tenant so downstream
  // handlers can read it without re-parsing the Host header.
  const requestHeaders = new Headers(request.headers);
  const subdomain = extractSubdomain(hostname);
  requestHeaders.set('x-tenant-subdomain', subdomain);
  requestHeaders.set('x-tenant-hostname', hostname);

  const forward = () =>
    NextResponse.next({ request: { headers: requestHeaders } });

  // Next.js internals and static assets: forward tenant headers, nothing else.
  if (
    pathname.startsWith('/_next/') ||
    pathname.startsWith('/favicon') ||
    /\.(?:jpg|jpeg|png|gif|svg|ico|css|js|map|woff2?|ttf|eot|webp|avif)$/.test(
      pathname
    )
  ) {
    return forward();
  }

  // --- 2. Rate limiting --------------------------------------------------
  if (
    pathname.startsWith('/api/auth/') ||
    pathname.startsWith('/api/contact') ||
    pathname.startsWith('/api/orders')
  ) {
    const isAuth = pathname.startsWith('/api/auth/');
    const clientId = RateLimiter.getClientIdentifier(request);
    const { allowed, resetTime } = RateLimiter.checkRateLimit(
      clientId,
      isAuth ? 10 : 50, // Stricter limits for auth
      15 * 60 * 1000 // 15 minutes
    );

    if (!allowed) {
      const response = Response.json(
        { error: 'Rate limit exceeded. Please try again later.' },
        { status: 429 }
      );
      response.headers.set('X-RateLimit-Limit', isAuth ? '10' : '50');
      response.headers.set('X-RateLimit-Remaining', '0');
      response.headers.set(
        'X-RateLimit-Reset',
        Math.ceil(resetTime / 1000).toString()
      );
      return SecurityHeaders.applyHeaders(response);
    }
  }

  // --- 3a. Admin API route protection ----------------------------------
  if (pathname.startsWith('/api/admin/') && !pathname.includes('/login')) {
    const authToken =
      request.cookies.get('auth-token')?.value ||
      request.headers.get('Authorization')?.replace('Bearer ', '');

    if (!authToken) {
      return Response.json(
        { error: 'Admin authentication required' },
        { status: 401 }
      );
    }

    try {
      const secret = new TextEncoder().encode(JWT_SECRET);
      const { payload } = await jwtVerify(authToken, secret);
      if (payload.role !== 'ADMIN' && payload.role !== 'SUPER_ADMIN') {
        return Response.json(
          { error: 'Admin access required' },
          { status: 403 }
        );
      }
    } catch {
      return Response.json({ error: 'Invalid admin token' }, { status: 401 });
    }
  }

  // Remaining API routes: forward tenant headers, skip the page-only logic.
  if (pathname.startsWith('/api/')) {
    return forward();
  }

  // --- 3b. Admin page protection --------------------------------------
  if (pathname.startsWith('/admin')) {
    // Allow access to the admin login page.
    if (pathname === '/admin/login') {
      return forward();
    }

    const authToken = request.cookies.get('auth-token')?.value;

    const redirectToLogin = () => {
      const url = request.nextUrl.clone();
      url.pathname = '/auth/login';
      url.searchParams.set('redirect', pathname);
      return NextResponse.redirect(url);
    };

    if (!authToken) {
      return redirectToLogin();
    }

    try {
      const secret = new TextEncoder().encode(JWT_SECRET);
      const { payload } = await jwtVerify(authToken, secret);

      if (payload.role !== 'ADMIN' && payload.role !== 'SUPER_ADMIN') {
        return redirectToLogin();
      }
    } catch {
      return redirectToLogin();
    }
  }

  // --- 4. Legacy URL redirects ---------------------------------------
  const redirectUrl = getRedirectUrl(pathname);
  if (redirectUrl) {
    const url = request.nextUrl.clone();
    url.pathname = redirectUrl;
    return NextResponse.redirect(url);
  }

  // --- 5. Security headers ------------------------------------------
  return SecurityHeaders.applyHeaders(forward());
}

/**
 * Simple redirect patterns for the proxy (kept inline to avoid imports).
 */
function getRedirectUrl(pathname: string): string | null {
  const redirectPatterns: Record<string, string> = {
    '/item/': '/menu/items/',
    '/product/': '/menu/items/',
    '/meal/': '/menu/items/',
    '/package/': '/packages/',
    '/bundle/': '/packages/',
    '/deal/': '/packages/',
    '/manu/': '/menu/',
    '/packges/': '/packages/',
    '/pakages/': '/packages/',
  };

  for (const [pattern, replacement] of Object.entries(redirectPatterns)) {
    if (pathname.startsWith(pattern)) {
      return pathname.replace(pattern, replacement);
    }
  }

  // Handle direct menu item access (legacy)
  const menuItemMatch = pathname.match(/^\/menu\/([^/]+)$/);
  if (menuItemMatch && !pathname.includes('/items/')) {
    return `/menu/items/${menuItemMatch[1]}`;
  }

  return null;
}

export const config = {
  matcher: [
    /*
     * Run on everything except Next.js static output and the favicon.
     * API routes ARE included so tenant headers reach Route Handlers.
     */
    '/((?!_next/static|_next/image|favicon.ico).*)',
  ],
};
