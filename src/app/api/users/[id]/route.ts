import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { requireAuth } from '@/lib/auth';
import { userSchema } from '@/lib/validations';
import { z } from 'zod';

const updateUserSchema = userSchema.partial().omit({ role: true });

export const PATCH = requireAuth(async (request: NextRequest, authUser) => {
  try {
    const url = new URL(request.url);
    const userId = url.pathname.split('/').pop();

    if (!userId) {
      return NextResponse.json(
        { error: 'User ID is required' },
        { status: 400 }
      );
    }

    // Load the target user to enforce same-tenant access.
    const targetUser = await db.user.findUnique({
      where: { id: userId },
      select: { id: true, tenantId: true },
    });

    if (!targetUser) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    // Users can only update their own profile; admins only within their tenant.
    const isSelf = authUser.id === userId;
    const isTenantAdmin =
      (authUser.role === 'ADMIN' || authUser.role === 'SUPER_ADMIN') &&
      authUser.tenantId === targetUser.tenantId;

    if (!isSelf && !isTenantAdmin) {
      return NextResponse.json(
        { error: 'Unauthorized to update this profile' },
        { status: 403 }
      );
    }

    const body = await request.json();
    const validatedData = updateUserSchema.parse(body);

    // Check if email is being changed and if it's already taken within the tenant
    if (validatedData.email) {
      const existingUser = await db.user.findFirst({
        where: {
          tenantId: targetUser.tenantId,
          email: validatedData.email.toLowerCase(),
          NOT: { id: userId },
        },
      });

      if (existingUser) {
        return NextResponse.json(
          { error: 'Email is already taken' },
          { status: 400 }
        );
      }
    }

    const updatedUser = await db.user.update({
      where: { id: userId },
      data: {
        ...validatedData,
        email: validatedData.email?.toLowerCase(),
      },
      include: {
        addresses: true,
      },
    });

    // Remove sensitive data
    const { passwordHash, ...userResponse } = updatedUser;

    return NextResponse.json({
      success: true,
      data: userResponse,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        {
          error: 'Validation failed',
          details: error.issues,
        },
        { status: 400 }
      );
    }

    console.error('Update user error:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
});

export const GET = requireAuth(async (request: NextRequest, authUser) => {
  try {
    const url = new URL(request.url);
    const userId = url.pathname.split('/').pop();

    if (!userId) {
      return NextResponse.json(
        { error: 'User ID is required' },
        { status: 400 }
      );
    }

    const user = await db.user.findUnique({
      where: { id: userId },
      include: {
        addresses: true,
      },
    });

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    // Users can only view their own profile; admins only within their tenant.
    const isSelf = authUser.id === userId;
    const isTenantAdmin =
      (authUser.role === 'ADMIN' || authUser.role === 'SUPER_ADMIN') &&
      authUser.tenantId === user.tenantId;

    if (!isSelf && !isTenantAdmin) {
      return NextResponse.json(
        { error: 'Unauthorized to view this profile' },
        { status: 403 }
      );
    }

    // Remove sensitive data
    const { passwordHash, ...userResponse } = user;

    return NextResponse.json({
      success: true,
      data: userResponse,
    });
  } catch (error) {
    console.error('Get user error:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
});
