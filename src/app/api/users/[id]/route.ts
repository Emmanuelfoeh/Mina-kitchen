import { withVendor } from '@/lib/request-context';
import { RESTAURANT_ACCOUNTS } from '@/lib/restaurant-accounts';
import { NextRequest, NextResponse } from 'next/server';
import { userSchema } from '@/lib/validations';
import { z } from 'zod';

// The role is server-controlled: a customer could otherwise promote themselves
// by including the field.
const updateUserSchema = userSchema.partial().omit({ role: true });

/** Your own account, or one of the restaurant's. Never an operator's. */
const openTo = (authUserId: string, userId: string) => ({
  id: userId,
  ...(authUserId !== userId && RESTAURANT_ACCOUNTS),
});

export const PATCH = withVendor(
  { auth: 'required' },
  async (request: NextRequest, { db, user: authUser }) => {
    try {
      const url = new URL(request.url);
      const userId = url.pathname.split('/').pop();

      if (!userId) {
        return NextResponse.json(
          { error: 'User ID is required' },
          { status: 400 }
        );
      }

      // Users can only update their own profile (unless admin)
      if (
        authUser.id !== userId &&
        authUser.role !== 'VENDOR_OWNER' &&
        authUser.role !== 'PLATFORM_ADMIN'
      ) {
        return NextResponse.json(
          { error: 'Unauthorized to update this profile' },
          { status: 403 }
        );
      }

      // Verify the target user exists within this vendor (this also enforces
      // that an admin override only applies to users in the same vendor).
      const targetUser = await db.user.findFirst({
        where: openTo(authUser.id, userId),
      });

      if (!targetUser) {
        return NextResponse.json({ error: 'User not found' }, { status: 404 });
      }

      const body = await request.json();
      const validatedData = updateUserSchema.parse(body);

      // Check if email is being changed and if it's already taken within vendor
      if (validatedData.email) {
        const existingUser = await db.user.findFirst({
          where: {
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
      const userResponse = { ...updatedUser };
      delete (userResponse as { passwordHash?: string }).passwordHash;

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
  }
);

export const GET = withVendor(
  { auth: 'required' },
  async (request: NextRequest, { db, user: authUser }) => {
    try {
      const url = new URL(request.url);
      const userId = url.pathname.split('/').pop();

      if (!userId) {
        return NextResponse.json(
          { error: 'User ID is required' },
          { status: 400 }
        );
      }

      // Users can only view their own profile (unless admin)
      if (
        authUser.id !== userId &&
        authUser.role !== 'VENDOR_OWNER' &&
        authUser.role !== 'PLATFORM_ADMIN'
      ) {
        return NextResponse.json(
          { error: 'Unauthorized to view this profile' },
          { status: 403 }
        );
      }

      const user = await db.user.findFirst({
        where: openTo(authUser.id, userId),
        include: {
          addresses: true,
        },
      });

      if (!user) {
        return NextResponse.json({ error: 'User not found' }, { status: 404 });
      }

      // Remove sensitive data
      const userResponse = { ...user };
      delete (userResponse as { passwordHash?: string }).passwordHash;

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
  }
);
