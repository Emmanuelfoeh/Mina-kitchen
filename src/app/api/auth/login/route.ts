import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { SignJWT } from 'jose';
import { db } from '@/lib/db';
import { getJwtSecret } from '@/lib/auth';
import { isPlatformHost } from '@/lib/platform-host';
import { getVendorFromHostname } from '@/lib/vendor';
import { SecurityMiddleware, SecurityHeaders } from '@/lib/security';
import {
  getFailureCount,
  recordFailure,
  clearFailures,
} from '@/lib/rate-limit';
import { z } from 'zod';
import { logger } from '@/lib/logger';

const loginSchema = z.object({
  email: z.email('Invalid email format').max(254),
  password: z.string().min(1, 'Password is required').max(128),
});

/** Failed attempts allowed against one account before it locks. */
const MAX_ACCOUNT_FAILURES = 5;
const LOCKOUT_WINDOW_MS = 15 * 60 * 1000;

/**
 * A bcrypt hash of a value nobody knows, compared against when the email does
 * not exist. Without it the "no such user" path returns immediately while the
 * "wrong password" path spends ~250ms hashing — a timing difference that tells
 * an attacker which emails are registered.
 */
const DUMMY_HASH =
  '$2b$12$zwx6MUTDf/le92DGlqUoOO3CdKeV.eo4tLqUl7XcjFytX8Jo0xkw2';

export async function POST(request: NextRequest) {
  try {
    // Validate request with rate limiting and security checks
    const validation = await SecurityMiddleware.validateRequest(request, {
      rateLimit: { maxRequests: 10, windowMs: 15 * 60 * 1000 }, // 10 attempts per 15 minutes
    });

    if (!validation.valid) {
      const response = NextResponse.json(
        { error: validation.error },
        { status: validation.error === 'Rate limit exceeded' ? 429 : 400 }
      );

      if (validation.headers) {
        Object.entries(validation.headers).forEach(([key, value]) => {
          response.headers.set(key, value);
        });
      }

      return SecurityHeaders.applyHeaders(response);
    }

    const body = await request.json();

    // Validate input
    const { email, password } = loginSchema.parse(body);
    const normalizedEmail = email.toLowerCase();

    // Two doors. On a restaurant's address its own people sign in. The
    // console's address belongs to no restaurant and admits only operators.
    const hostname =
      request.headers.get('x-vendor-hostname') ||
      request.headers.get('host') ||
      '';
    const atConsole = isPlatformHost(hostname);
    const vendor = atConsole ? null : await getVendorFromHostname(hostname);

    if (!vendor && !atConsole) {
      return SecurityHeaders.applyHeaders(
        NextResponse.json({ error: 'Store not found' }, { status: 404 })
      );
    }

    // Lock out per account, not per IP. The IP limit above throttles a single
    // source; this stops credential stuffing against one account from a
    // rotating pool of addresses.
    const accountKey = `login:${vendor?.id ?? 'platform'}:${normalizedEmail}`;
    const failures = await getFailureCount(accountKey);

    if (failures >= MAX_ACCOUNT_FAILURES) {
      return SecurityHeaders.applyHeaders(
        NextResponse.json(
          {
            error: 'Account temporarily locked due to too many failed attempts',
          },
          { status: 429 }
        )
      );
    }

    // An email is unique per restaurant, not across the platform. Anyone else at
    // the console is answered exactly as if the account did not exist.
    const user = await db.user.findFirst({
      where: {
        email: normalizedEmail,
        ...(vendor ? { vendorId: vendor.id } : { role: 'PLATFORM_ADMIN' }),
      },
      include: {
        addresses: true,
      },
    });

    // Always run a comparison, even when the email is unknown, so both paths
    // cost the same. See DUMMY_HASH.
    const isValidPassword = await bcrypt.compare(
      password,
      user?.passwordHash ?? DUMMY_HASH
    );

    if (!user || !isValidPassword) {
      await recordFailure(accountKey, LOCKOUT_WINDOW_MS);

      return SecurityHeaders.applyHeaders(
        NextResponse.json(
          { error: 'Invalid email or password' },
          { status: 401 }
        )
      );
    }

    // Clear failed attempts on successful login
    await clearFailures(accountKey);

    // Only said to someone who knows the password.
    if (user.disabledAt) {
      return SecurityHeaders.applyHeaders(
        NextResponse.json(
          {
            error: vendor
              ? `This account has been disabled. Please contact ${vendor.name}.`
              : 'This account has been disabled.',
          },
          { status: 403 }
        )
      );
    }

    // Generate JWT token with shorter expiry for security using jose.
    // vendorId binds the token to the store it was issued for.
    const secret = getJwtSecret();
    const token = await new SignJWT({
      userId: user.id,
      email: user.email,
      role: user.role,
      vendorId: user.vendorId,
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt()
      .setExpirationTime('24h') // 24 hours
      .sign(secret);

    // Remove sensitive data from response
    const userResponse = { ...user };
    delete (userResponse as { passwordHash?: string }).passwordHash;

    // Security audit trail. Identifiers only — never the email or token.
    logger.info('auth.login', { userId: user.id, vendorId: user.vendorId });

    // Create response with httpOnly cookie
    const response = NextResponse.json({
      success: true,
      data: {
        user: userResponse,
        token,
      },
    });

    // Set secure httpOnly cookie for session management
    response.cookies.set('auth-token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax', // Changed to lax for better compatibility with redirects
      maxAge: 24 * 60 * 60, // 24 hours
      path: '/',
    });

    return SecurityHeaders.applyHeaders(response);
  } catch (error) {
    console.error('Login error:', error);

    if (error instanceof z.ZodError) {
      return SecurityHeaders.applyHeaders(
        NextResponse.json(
          {
            error: 'Validation failed',
            details: error.issues.map(issue => ({
              field: issue.path.join('.'),
              message: issue.message,
            })),
          },
          { status: 400 }
        )
      );
    }

    return SecurityHeaders.applyHeaders(
      NextResponse.json({ error: 'Internal server error' }, { status: 500 })
    );
  }
}
