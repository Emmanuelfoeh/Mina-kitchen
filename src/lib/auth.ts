import { jwtVerify } from 'jose';
import { NextRequest } from 'next/server';
import { db } from '@/lib/db';

const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: 'CUSTOMER' | 'ADMIN' | 'SUPER_ADMIN';
  tenantId: string;
}

export async function getAuthUser(
  request: NextRequest
): Promise<AuthUser | null> {
  try {
    // Get token from cookie or Authorization header
    const token =
      request.cookies.get('auth-token')?.value ||
      request.headers.get('Authorization')?.replace('Bearer ', '');

    if (!token) {
      return null;
    }

    // Verify token using jose (Edge Runtime compatible)
    const secret = new TextEncoder().encode(JWT_SECRET);
    const { payload } = await jwtVerify(token, secret);

    // Get user from database
    const user = await db.user.findUnique({
      where: { id: payload.userId as string },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        tenantId: true,
      },
    });

    return user;
  } catch (error) {
    console.error('Auth error:', error);
    return null;
  }
}

function jsonError(message: string, status: number): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export function requireAuth<T = any>(
  handler: (
    request: NextRequest,
    user: AuthUser,
    context?: T
  ) => Promise<Response>
) {
  return async (request: NextRequest, context?: T) => {
    const user = await getAuthUser(request);

    if (!user) {
      return jsonError('Authentication required', 401);
    }

    return handler(request, user, context);
  };
}

export function requireAdmin<T = any>(
  handler: (
    request: NextRequest,
    user: AuthUser,
    context?: T
  ) => Promise<Response>
) {
  return async (request: NextRequest, context?: T) => {
    const user = await getAuthUser(request);

    if (!user) {
      return jsonError('Authentication required', 401);
    }

    if (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN') {
      return jsonError('Admin access required', 403);
    }

    return handler(request, user, context);
  };
}

export function requireSuperAdmin<T = any>(
  handler: (
    request: NextRequest,
    user: AuthUser,
    context?: T
  ) => Promise<Response>
) {
  return async (request: NextRequest, context?: T) => {
    const user = await getAuthUser(request);

    if (!user) {
      return jsonError('Authentication required', 401);
    }

    if (user.role !== 'SUPER_ADMIN') {
      return jsonError('Forbidden: Super admin access required', 403);
    }

    return handler(request, user, context);
  };
}
