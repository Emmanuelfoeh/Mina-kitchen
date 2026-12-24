import { withVendor } from '@/lib/request-context';
import { areOwnDishes, NOT_OWN_DISH } from '@/lib/package-dishes';
import { assertWithinPlan, PlanLimitError } from '@/lib/plan-limits';
import type { ScopedDb } from '@/lib/db-scoped';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { generateSlug } from '@/lib/utils';
import { parsePagination, paginationMeta } from '@/lib/query-params';

const packageSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  description: z.string().min(1, 'Description is required'),
  type: z.enum(['DAILY', 'WEEKLY', 'MONTHLY']),
  price: z.number().min(0, 'Price must be positive'),
  image: z.string().optional(),
  isActive: z.boolean().default(true),
  features: z.array(z.string()).default([]),
  seoTitle: z.string().optional(),
  seoDescription: z.string().optional(),
  includedItems: z
    .array(
      z.object({
        menuItemId: z.string(),
        quantity: z.number().min(1),
        includedCustomizations: z.array(z.string()).default([]),
      })
    )
    .default([]),
});

// Helper function to generate unique slug
async function generateUniqueSlug(db: ScopedDb, name: string): Promise<string> {
  const baseSlug = generateSlug(name);
  let slug = baseSlug;
  let counter = 1;

  // Ensure slug is unique within vendor
  while (true) {
    const existingPackage = await db.package.findFirst({
      where: {
        slug,
      },
    });

    if (!existingPackage) {
      break;
    }

    slug = `${baseSlug}-${counter}`;
    counter++;
  }

  return slug;
}

// GET /api/admin/packages - List all packages for admin
export const GET = withVendor(
  { capability: 'packages:read' },
  async (request: NextRequest, { db }) => {
    try {
      const { searchParams } = new URL(request.url);
      const pagination = parsePagination(searchParams, 50);
      const { limit, skip } = pagination;
      const search = searchParams.get('search') || '';
      const status = searchParams.get('status') || '';
      const type = searchParams.get('type') || '';

      // Build where clause with vendor filter
      const where: {
        OR?: Array<{
          name?: { contains: string; mode: 'insensitive' };
          description?: { contains: string; mode: 'insensitive' };
        }>;
        isActive?: boolean;
        type?: 'DAILY' | 'WEEKLY' | 'MONTHLY';
      } = {};

      if (search) {
        where.OR = [
          { name: { contains: search, mode: 'insensitive' } },
          { description: { contains: search, mode: 'insensitive' } },
        ];
      }

      if (status && status !== 'all') {
        where.isActive = status === 'active';
      }

      if (type && type !== 'all') {
        where.type = type.toUpperCase() as 'DAILY' | 'WEEKLY' | 'MONTHLY';
      }

      const [packages, totalCount] = await Promise.all([
        db.package.findMany({
          where,
          skip,
          take: limit,
          include: {
            includedItems: {
              include: {
                menuItem: {
                  include: {
                    category: true,
                  },
                },
              },
            },
          },
          orderBy: {
            createdAt: 'desc',
          },
        }),
        db.package.count({ where }),
      ]);

      // Transform packages to match frontend expectations
      const transformedPackages = packages.map(
        (pkg: (typeof packages)[number]) => ({
          ...pkg,
          type: pkg.type.toLowerCase() as 'daily' | 'weekly' | 'monthly',
          features:
            typeof pkg.features === 'string'
              ? JSON.parse(pkg.features)
              : pkg.features,
          includedItems: pkg.includedItems.map(
            (item: (typeof pkg.includedItems)[number]) => ({
              menuItemId: item.menuItemId,
              quantity: item.quantity,
              includedCustomizations:
                typeof item.includedCustomizations === 'string'
                  ? JSON.parse(item.includedCustomizations)
                  : item.includedCustomizations,
            })
          ),
        })
      );

      return NextResponse.json({
        success: true,
        data: {
          packages: transformedPackages,
          pagination: paginationMeta(pagination, totalCount),
        },
      });
    } catch (error) {
      console.error('Get packages error:', error);
      return NextResponse.json(
        { error: 'Failed to fetch packages' },
        { status: 500 }
      );
    }
  }
);

// POST /api/admin/packages - Create new package
export const POST = withVendor(
  { capability: 'packages:write' },
  async (request: NextRequest, { db, vendor }) => {
    try {
      await assertWithinPlan(vendor, 'packages');

      const body = await request.json();
      const validatedData = packageSchema.parse(body);

      if (!(await areOwnDishes(db, validatedData.includedItems))) {
        return NextResponse.json({ error: NOT_OWN_DISH }, { status: 400 });
      }

      // Generate unique slug for this vendor
      const slug = await generateUniqueSlug(db, validatedData.name);

      // Create package with related data
      const packageData = await db.package.create({
        data: {
          name: validatedData.name,
          vendorId: vendor.id,
          slug: slug,
          description: validatedData.description,
          type: validatedData.type,
          price: validatedData.price,
          ...(validatedData.image && { image: validatedData.image }),
          isActive: validatedData.isActive,
          features: JSON.stringify(validatedData.features),
          ...(validatedData.seoTitle && { seoTitle: validatedData.seoTitle }),
          ...(validatedData.seoDescription && {
            seoDescription: validatedData.seoDescription,
          }),
          // Create package items if provided
          ...(validatedData.includedItems.length > 0 && {
            includedItems: {
              create: validatedData.includedItems.map(item => ({
                menuItemId: item.menuItemId,
                quantity: item.quantity,
                includedCustomizations: JSON.stringify(
                  item.includedCustomizations
                ),
              })),
            },
          }),
        },
        include: {
          includedItems: {
            include: {
              menuItem: {
                include: {
                  category: true,
                },
              },
            },
          },
        },
      });

      // Transform response to match frontend expectations
      const transformedPackage = {
        ...packageData,
        type: packageData.type.toLowerCase() as 'daily' | 'weekly' | 'monthly',
        features: JSON.parse(packageData.features as string),
        includedItems: packageData.includedItems.map(
          (item: (typeof packageData.includedItems)[number]) => ({
            menuItemId: item.menuItemId,
            quantity: item.quantity,
            includedCustomizations: JSON.parse(
              item.includedCustomizations as string
            ),
          })
        ),
      };

      return NextResponse.json({
        success: true,
        data: transformedPackage,
        message: 'Package created successfully',
      });
    } catch (error) {
      // A plan limit is an expected outcome, not an unexpected failure —
      // `withVendor` turns it into a 402 that names the limit. The catch-all
      // below is for things that genuinely went wrong.
      if (error instanceof PlanLimitError) throw error;

      if (error instanceof z.ZodError) {
        return NextResponse.json(
          {
            error: 'Validation failed',
            details: error.issues,
          },
          { status: 400 }
        );
      }

      console.error('Create package error:', error);
      return NextResponse.json(
        { error: 'Failed to create package' },
        { status: 500 }
      );
    }
  }
);
