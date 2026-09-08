import { withVendor } from '@/lib/request-context';
import { assertWithinPlan, PlanLimitError } from '@/lib/plan-limits';
import { publishIfReady } from '@/lib/vendor-publishing';
import { NextRequest, NextResponse } from 'next/server';
import { generateUniqueSlug } from '@/lib/slug';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { parsePagination, paginationMeta } from '@/lib/query-params';

const menuItemSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  description: z.string().min(1, 'Description is required'),
  basePrice: z.number().min(0, 'Price must be positive'),
  categoryId: z.string().min(1, 'Category is required'),
  status: z.enum(['ACTIVE', 'INACTIVE', 'SOLD_OUT', 'LOW_STOCK']),
  image: z
    .string()
    .refine(
      val => {
        if (!val || val === '') return true; // Allow empty string
        // Allow full URLs or relative paths starting with /
        return val.startsWith('http') || val.startsWith('/');
      },
      { message: 'Invalid image URL or path' }
    )
    .optional(),
  tags: z.array(z.string()).default([]),
  chefNotes: z.string().optional(),
  preparationTime: z.number().min(0).optional(),
  allergens: z.array(z.string()).default([]),
  seoTitle: z.string().optional(),
  seoDescription: z.string().optional(),
  customizations: z
    .array(
      z.object({
        id: z.string().optional(), // For existing customizations
        name: z.string(),
        type: z.enum(['radio', 'checkbox', 'text']),
        required: z.boolean(),
        maxSelections: z.number().optional(),
        options: z.array(
          z.object({
            id: z.string().optional(), // For existing options
            name: z.string(),
            priceModifier: z.number(),
            isAvailable: z.boolean(),
          })
        ),
      })
    )
    .default([]),
});

// GET /api/admin/menu/items - List all menu items
export const GET = withVendor(
  { capability: 'menu:read' },
  async (request: NextRequest, { db }) => {
    try {
      const { searchParams } = new URL(request.url);
      const pagination = parsePagination(searchParams, 50);
      const { limit, skip } = pagination;
      const search = searchParams.get('search') || '';
      const categoryId = searchParams.get('categoryId') || '';
      const status = searchParams.get('status') || '';

      // Build where clause with vendor filter
      const where: Prisma.MenuItemWhereInput = {};

      if (search) {
        where.OR = [
          { name: { contains: search, mode: 'insensitive' } },
          { description: { contains: search, mode: 'insensitive' } },
        ];
      }

      if (categoryId && categoryId !== 'all') {
        where.categoryId = categoryId;
      }

      if (status && status !== 'all') {
        where.status = status as Prisma.MenuItemWhereInput['status'];
      }

      const [items, totalCount] = await Promise.all([
        db.menuItem.findMany({
          where,
          skip,
          take: limit,
          include: {
            category: true,
            customizations: {
              include: {
                options: true,
              },
            },
          },
          orderBy: {
            createdAt: 'desc',
          },
        }),
        db.menuItem.count({ where }),
      ]);

      return NextResponse.json({
        success: true,
        data: {
          items,
          pagination: paginationMeta(pagination, totalCount),
        },
      });
    } catch (error) {
      console.error('Get menu items error:', error);
      return NextResponse.json(
        { error: 'Failed to fetch menu items' },
        { status: 500 }
      );
    }
  }
);

// POST /api/admin/menu/items - Create new menu item
export const POST = withVendor(
  { capability: 'menu:write' },
  async (request: NextRequest, { db, vendor, actor }) => {
    try {
      // Before the write, not after: a 402 that arrives once the row exists
      // is not a limit.
      await assertWithinPlan(vendor, 'menuItems');

      const body = await request.json();
      const validatedData = menuItemSchema.parse(body);

      // The category must belong to this vendor. Without the check an admin of
      // one store could attach an item to another store's category — the single
      // cross-vendor reference the rest of the isolation work prevents.
      const category = await db.menuCategory.findFirst({
        where: { id: validatedData.categoryId },
        select: { id: true },
      });

      if (!category) {
        return NextResponse.json(
          { error: 'Category not found' },
          { status: 400 }
        );
      }

      // The slug is the item's public URL identity. It is set once, here, and
      // deliberately not regenerated on rename so existing links keep working.
      const slug = await generateUniqueSlug({
        model: 'menuItem',
        name: validatedData.name,
        vendorId: vendor.id,
      });

      // Create menu item with related data
      const menuItem = await db.menuItem.create({
        data: {
          name: validatedData.name,
          slug,
          description: validatedData.description,
          basePrice: validatedData.basePrice,
          categoryId: validatedData.categoryId,
          vendorId: vendor.id,
          status: validatedData.status,
          image: validatedData.image || '/placeholder-food.svg',
          tags: JSON.stringify(validatedData.tags),
          chefNotes: validatedData.chefNotes,
          preparationTime: validatedData.preparationTime,
          allergens: validatedData.allergens,
          seoTitle: validatedData.seoTitle,
          seoDescription: validatedData.seoDescription,
          // Create customizations if provided
          ...(validatedData.customizations.length > 0 && {
            customizations: {
              create: validatedData.customizations.map(custom => ({
                name: custom.name,
                type: custom.type.toUpperCase() as
                  | 'RADIO'
                  | 'CHECKBOX'
                  | 'TEXT',
                required: custom.required,
                maxSelections: custom.maxSelections,
                options: {
                  create: custom.options,
                },
              })),
            },
          }),
        },
        include: {
          category: true,
          customizations: {
            include: {
              options: true,
            },
          },
        },
      });

      // A verified vendor with nothing on the menu is not yet reachable.
      // This may be the item that changes that.
      const published = await publishIfReady(vendor.id, { actor, request });

      return NextResponse.json({
        success: true,
        data: menuItem,
        published,
        message: published
          ? 'Menu item created — your storefront is now live.'
          : 'Menu item created successfully',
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

      console.error('Create menu item error:', error);
      return NextResponse.json(
        { error: 'Failed to create menu item' },
        { status: 500 }
      );
    }
  }
);
