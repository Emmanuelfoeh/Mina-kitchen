import { withVendor } from '@/lib/request-context';
import { AuditAction, changedFields, recordAudit } from '@/lib/audit';
import {
  findAccount,
  RESTAURANT_ACCOUNTS,
  revokeInvitations,
} from '@/lib/restaurant-accounts';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

const updateUserSchema = z.object({
  name: z.string().min(1).optional(),
  email: z.email().optional(),
  phone: z.string().optional(),
  role: z.enum(['CUSTOMER', 'VENDOR_STAFF', 'VENDOR_OWNER']).optional(),
  disabled: z.boolean().optional(),
});

// GET /api/admin/users/[id] - Get user details
export const GET = withVendor(
  { capability: 'customers:read' },
  async (request: NextRequest, { db }) => {
    try {
      const url = new URL(request.url);
      const userId = url.pathname.split('/').pop();

      if (!userId) {
        return NextResponse.json(
          { error: 'User ID is required' },
          { status: 400 }
        );
      }

      const user = await findAccount(db, userId);

      if (!user) {
        return NextResponse.json({ error: 'User not found' }, { status: 404 });
      }

      return NextResponse.json({
        success: true,
        data: user,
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

// PATCH /api/admin/users/[id] - Update user
export const PATCH = withVendor(
  { capability: 'staff:manage' },
  async (request: NextRequest, { db, vendor, user: authUser, actor }) => {
    try {
      const url = new URL(request.url);
      const userId = url.pathname.split('/').pop();

      if (!userId) {
        return NextResponse.json(
          { error: 'User ID is required' },
          { status: 400 }
        );
      }

      const body = await request.json();
      const { disabled, ...validatedData } = updateUserSchema.parse(body);

      // Check if user exists within this vendor
      const existingUser = await db.user.findFirst({
        where: { id: userId, ...RESTAURANT_ACCOUNTS },
      });

      if (!existingUser) {
        return NextResponse.json({ error: 'User not found' }, { status: 404 });
      }

      // Prevent admin from disabling themselves
      if (disabled && userId === authUser.id) {
        return NextResponse.json(
          { error: 'Cannot disable your own account' },
          { status: 400 }
        );
      }

      // Prevent admin from removing their own admin role
      if (
        validatedData.role &&
        validatedData.role !== existingUser.role &&
        userId === authUser.id
      ) {
        return NextResponse.json(
          { error: 'Cannot remove your own admin privileges' },
          { status: 400 }
        );
      }

      // Check if email is being changed and if it's already taken
      if (validatedData.email && validatedData.email !== existingUser.email) {
        const emailExists = await db.user.findFirst({
          where: {
            email: validatedData.email.toLowerCase(),
            NOT: { id: userId },
          },
        });

        if (emailExists) {
          return NextResponse.json(
            { error: 'Email is already taken' },
            { status: 400 }
          );
        }
      }

      // Update user
      const updatedUser = await db.user.update({
        where: { id: userId },
        data: {
          ...validatedData,
          email: validatedData.email?.toLowerCase(),
          ...(disabled !== undefined && {
            // Saving the form again keeps the date it first happened.
            disabledAt: disabled
              ? (existingUser.disabledAt ?? new Date())
              : null,
          }),
        },
        include: {
          addresses: true,
          _count: {
            select: {
              orders: true,
              addresses: true,
            },
          },
        },
      });

      if (disabled) await revokeInvitations(db, [userId]);

      // Remove sensitive data
      const userResponse = { ...updatedUser };
      delete (userResponse as { passwordHash?: string }).passwordHash;

      const diff = changedFields(
        existingUser as unknown as Record<string, unknown>,
        updatedUser as unknown as Record<string, unknown>
      );

      await recordAudit({
        action:
          validatedData.role && validatedData.role !== existingUser.role
            ? AuditAction.UserRoleChanged
            : AuditAction.UserUpdated,
        actor,
        request,
        vendor: { id: vendor.id, subdomain: vendor.subdomain },
        target: { type: 'User', id: userId, label: existingUser.email },
        before: diff.before,
        after: diff.after,
      });

      return NextResponse.json({
        success: true,
        data: userResponse,
        message: 'User updated successfully',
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

// DELETE /api/admin/users/[id] - Disable the account. Its orders stay.
export const DELETE = withVendor(
  { capability: 'staff:manage' },
  async (request: NextRequest, { db, vendor, user: authUser, actor }) => {
    try {
      const url = new URL(request.url);
      const userId = url.pathname.split('/').pop();

      if (!userId) {
        return NextResponse.json(
          { error: 'User ID is required' },
          { status: 400 }
        );
      }

      // Prevent admin from deleting themselves
      if (userId === authUser.id) {
        return NextResponse.json(
          { error: 'Cannot delete your own account' },
          { status: 400 }
        );
      }

      // Check if user exists within this vendor
      const existingUser = await db.user.findFirst({
        where: { id: userId, ...RESTAURANT_ACCOUNTS },
      });

      if (!existingUser) {
        return NextResponse.json({ error: 'User not found' }, { status: 404 });
      }

      const disabledAt = existingUser.disabledAt ?? new Date();
      await db.user.update({ where: { id: userId }, data: { disabledAt } });
      await revokeInvitations(db, [userId]);

      await recordAudit({
        action: AuditAction.UserDeleted,
        actor,
        request,
        vendor: { id: vendor.id, subdomain: vendor.subdomain },
        target: { type: 'User', id: userId, label: existingUser.email },
        before: { disabledAt: existingUser.disabledAt },
        after: { disabledAt },
      });

      return NextResponse.json({
        success: true,
        message: 'Account disabled',
      });
    } catch (error) {
      console.error('Delete user error:', error);
      return NextResponse.json(
        { error: 'Internal server error' },
        { status: 500 }
      );
    }
  }
);
