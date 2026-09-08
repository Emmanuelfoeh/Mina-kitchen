import { withVendor } from '@/lib/request-context';
import { AuditAction, recordAudit } from '@/lib/audit';
import { NextRequest, NextResponse } from 'next/server';
import { userSchema } from '@/lib/validations';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { parsePagination, parseSort, paginationMeta } from '@/lib/query-params';

/**
 * Diners only. Staff arrive through `/api/admin/staff/invitations`, where the
 * person themselves proves they own the address and chooses their own
 * password — rather than the vendor picking one and knowing it.
 */
const createUserSchema = userSchema.extend({
  role: z.literal('CUSTOMER').default('CUSTOMER'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
});

const bulkUpdateSchema = z.object({
  userIds: z.array(z.string()),
  isVerified: z.boolean().optional(),
  role: z.enum(['CUSTOMER', 'VENDOR_STAFF', 'VENDOR_OWNER']).optional(),
  bulkAction: z.boolean(),
});

// GET /api/admin/users - List all users with pagination and filtering
const SORTABLE_FIELDS = [
  'createdAt',
  'name',
  'email',
  'role',
  'isVerified',
] as const;

export const GET = withVendor(
  { capability: 'customers:read' },
  async (request: NextRequest, { db }) => {
    try {
      const { searchParams } = new URL(request.url);
      const pagination = parsePagination(searchParams, 20);
      const { limit, skip } = pagination;
      const search = searchParams.get('search') || '';
      const role = searchParams.get('role') || 'all';
      const status = searchParams.get('status') || 'all';
      // Only these columns may be sorted on; anything else fell through to
      // Prisma as an unknown field and surfaced as a 500.
      const sort = parseSort(searchParams, SORTABLE_FIELDS, 'createdAt');

      // Build where clause
      const where: {
        OR?: Array<{
          name?: { contains: string; mode: 'insensitive' };
          email?: { contains: string; mode: 'insensitive' };
          id?: { contains: string; mode: 'insensitive' };
        }>;
        role?: 'CUSTOMER' | 'VENDOR_OWNER';
        isVerified?: boolean;
        vendorId?: string;
      } = {};

      // Search filter
      if (search) {
        where.OR = [
          { name: { contains: search, mode: 'insensitive' } },
          { email: { contains: search, mode: 'insensitive' } },
          { id: { contains: search, mode: 'insensitive' } },
        ];
      }

      // Role filter
      if (role !== 'all') {
        where.role = role as 'CUSTOMER' | 'VENDOR_OWNER';
      }

      // Status filter
      if (status !== 'all') {
        where.isVerified = status === 'active';
      }

      // Get users with pagination
      const [users, totalCount] = await Promise.all([
        db.user.findMany({
          where,
          skip,
          take: limit,
          orderBy: { [sort.field]: sort.order },
          select: {
            id: true,
            email: true,
            name: true,
            phone: true,
            role: true,
            isVerified: true,
            createdAt: true,
            updatedAt: true,
            _count: {
              select: {
                orders: true,
                addresses: true,
              },
            },
          },
        }),
        db.user.count({ where }),
      ]);

      return NextResponse.json({
        success: true,
        data: {
          users,
          pagination: paginationMeta(pagination, totalCount),
        },
      });
    } catch (error) {
      console.error('Get users error:', error);
      return NextResponse.json(
        { error: 'Internal server error' },
        { status: 500 }
      );
    }
  }
);

// POST /api/admin/users - Create new user
export const POST = withVendor(
  { capability: 'staff:manage' },
  async (request: NextRequest, { db, vendor, actor }) => {
    try {
      const body = await request.json();
      const validatedData = createUserSchema.parse(body);

      // Check if email already exists within this vendor
      const existingUser = await db.user.findFirst({
        where: { email: validatedData.email.toLowerCase() },
      });

      if (existingUser) {
        return NextResponse.json(
          { error: 'Email is already taken' },
          { status: 400 }
        );
      }

      // Hash password
      const passwordHash = await bcrypt.hash(validatedData.password, 12);

      // Create user
      const newUser = await db.user.create({
        data: {
          name: validatedData.name,
          email: validatedData.email.toLowerCase(),
          phone: validatedData.phone,
          role: validatedData.role,
          vendorId: vendor.id,
          isVerified: validatedData.isVerified ?? true,
          passwordHash,
        },
        select: {
          id: true,
          email: true,
          name: true,
          phone: true,
          role: true,
          isVerified: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      await recordAudit({
        action: AuditAction.UserCreated,
        actor,
        request,
        vendor: { id: vendor.id, subdomain: vendor.subdomain },
        target: { type: 'User', id: newUser.id, label: newUser.email },
        after: {
          email: newUser.email,
          name: newUser.name,
          role: newUser.role,
          isVerified: newUser.isVerified,
        },
      });

      return NextResponse.json({
        success: true,
        data: newUser,
        message: 'User created successfully',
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

      console.error('Create user error:', error);
      return NextResponse.json(
        { error: 'Internal server error' },
        { status: 500 }
      );
    }
  }
);

// PATCH /api/admin/users - Bulk update users
export const PATCH = withVendor(
  { capability: 'staff:manage' },
  async (request: NextRequest, { db, vendor, user: authUser, actor }) => {
    try {
      const body = await request.json();
      const validatedData = bulkUpdateSchema.parse(body);

      if (!validatedData.bulkAction) {
        return NextResponse.json(
          { error: 'Invalid bulk action request' },
          { status: 400 }
        );
      }

      // Prepare update data
      const updateData: {
        isVerified?: boolean;
        role?: 'CUSTOMER' | 'VENDOR_STAFF' | 'VENDOR_OWNER';
      } = {};
      if (validatedData.isVerified !== undefined) {
        updateData.isVerified = validatedData.isVerified;
      }
      if (validatedData.role !== undefined) {
        updateData.role = validatedData.role;
      }

      // Prevent admin from deactivating themselves
      if (
        validatedData.isVerified === false &&
        validatedData.userIds.includes(authUser.id)
      ) {
        return NextResponse.json(
          { error: 'Cannot deactivate your own account' },
          { status: 400 }
        );
      }

      // Update users
      const updatedUsers = await db.user.updateMany({
        where: {
          id: { in: validatedData.userIds },
        },
        data: updateData,
      });

      await recordAudit({
        action:
          validatedData.role !== undefined
            ? AuditAction.UserRoleChanged
            : AuditAction.UserUpdated,
        actor,
        request,
        vendor: { id: vendor.id, subdomain: vendor.subdomain },
        target: {
          type: 'User',
          id: validatedData.userIds.join(','),
          label: `${updatedUsers.count} user(s)`,
        },
        after: { ...updateData, userIds: validatedData.userIds },
      });

      return NextResponse.json({
        success: true,
        data: {
          updatedCount: updatedUsers.count,
        },
        message: `Successfully updated ${updatedUsers.count} user(s)`,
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

      console.error('Bulk update users error:', error);
      return NextResponse.json(
        { error: 'Internal server error' },
        { status: 500 }
      );
    }
  }
);
