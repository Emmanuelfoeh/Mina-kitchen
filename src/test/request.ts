import { NextRequest } from 'next/server';
import { SignJWT } from 'jose';

import { getJwtSecret } from '@/lib/auth';

/**
 * Helpers for calling route handlers directly in tests.
 *
 * A route handler is just `(NextRequest) => Response`, so it can be invoked
 * without a server — but it expects two things middleware normally provides:
 * the `x-tenant-hostname` header that resolves the tenant, and an `auth-token`
 * cookie. This module builds both.
 */

export const TEST_HOST = 'localhost';

/**
 * The headers of the most recent `makeRequest`.
 *
 * Route handlers reach the tenant two ways: via the NextRequest (getAuthUser)
 * and via `headers()` from next/headers (getCurrentTenantId). The latter needs
 * Next's request context, which doesn't exist when a handler is called
 * directly, so tests mock next/headers to return this — which is exactly what
 * middleware would have supplied:
 *
 *   jest.mock('next/headers', () => ({
 *     headers: async () => require('@/test/request').currentTestHeaders(),
 *   }));
 */
let lastHeaders = new Headers();

export function currentTestHeaders(): Headers {
  return lastHeaders;
}

/** Mint a token exactly as /api/auth/login does. */
export async function signTestToken(user: {
  id: string;
  email: string;
  role: string;
  tenantId: string;
}): Promise<string> {
  return new SignJWT({
    userId: user.id,
    email: user.email,
    role: user.role,
    tenantId: user.tenantId,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(getJwtSecret());
}

export interface MakeRequestOptions {
  method?: string;
  body?: unknown;
  /** Token from `signTestToken`. Omit for an anonymous request. */
  token?: string;
  searchParams?: Record<string, string>;
  host?: string;
  headers?: Record<string, string>;
  /**
   * Client IP for rate limiting. Defaults to a fresh address per request so
   * the in-process limiter doesn't leak between tests; pass a fixed value to
   * exercise the limiter deliberately.
   */
  clientIp?: string;
}

let ipCounter = 0;

function nextClientIp(): string {
  ipCounter += 1;
  return `10.0.${Math.floor(ipCounter / 256) % 256}.${ipCounter % 256}`;
}

/**
 * Build a NextRequest for a route handler.
 *
 * `path` is the pathname the handler sees, e.g. '/api/orders'. Handlers that
 * read an id from the URL (several parse `pathname.split('/')`) need the full
 * path including that segment.
 */
export function makeRequest(
  path: string,
  {
    method = 'GET',
    body,
    token,
    searchParams,
    host = TEST_HOST,
    headers = {},
    clientIp = nextClientIp(),
  }: MakeRequestOptions = {}
): NextRequest {
  const url = new URL(`http://${host}${path}`);
  for (const [key, value] of Object.entries(searchParams ?? {})) {
    url.searchParams.set(key, value);
  }

  const requestHeaders = new Headers({
    'content-type': 'application/json',
    host,
    // Middleware sets these; route handlers and getAuthUser read them to
    // resolve the tenant.
    'x-tenant-hostname': host,
    'x-tenant-subdomain': 'default',
    'x-forwarded-for': clientIp,
    ...headers,
  });

  if (token) {
    requestHeaders.set('cookie', `auth-token=${token}`);
  }

  lastHeaders = requestHeaders;

  return new NextRequest(url, {
    method,
    headers: requestHeaders,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** Parse a handler's Response into `{ status, body }`. */
export async function readJson<T = Record<string, unknown>>(
  response: Response
): Promise<{ status: number; body: T }> {
  return { status: response.status, body: (await response.json()) as T };
}
