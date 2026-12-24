import { sendData } from '@/lib/api-response';
import { withVendor } from '@/lib/request-context';
import type { MenuItemStatusChange } from '@/types';
import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';

const menuItemSchema = z.object({
  name: z.string().min(1, 'Name is required').optional(),
  description: z.string().min(1, 'Description is required').optional(),
  basePrice: z.number().min(0, 'Price must be positive').optional(),
  categoryId: z.string().min(1, 'Category is required').optional(),
  status: z.enum(['ACTIVE', 'INACTIVE', 'SOLD_OUT', 'LOW_STOCK']).optional(),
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
  tags: z.array(z.string()).optional(),
  chefNotes: z.string().optional(),
  preparationTime: z.number().min(0).optional(),
  allergens: z.array(z.string()).optional(),
  seoTitle: z.string().optional(),
  seoDescription: z.string().optional(),
  customizations: z
    .array(
      z.object({
        id: z.string().optional(),
        name: z.string(),
        type: z.enum(['radio', 'checkbox', 'text']),
        required: z.boolean(),
        maxSelections: z.number().optional(),
        options: z.array(
          z.object({
            id: z.string().optional(),
            name: z.string(),
            priceModifier: z.number(),
            isAvailable: z.boolean(),
          })
        ),
      })
    )
    .optional(),
});

// GET /api/admin/menu/items/[id] - Get single menu item
export const GET = withVendor<{ params: Promise<{ id: string }> }>(
  { capability: 'menu:read' },
  async (request: NextRequest, { db }, context) => {
    try {
      if (!context?.params) {
        return NextResponse.json(
          { error: 'Menu item ID is required' },
          { status: 400 }
        );
      }

      const { id } = await context.params;

      const menuItem = await db.menuItem.findFirst({
        where: {
          id,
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

      if (!menuItem) {
        return NextResponse.json(
          { error: 'Menu item not found' },
          { status: 404 }
        );
      }

      return NextResponse.json({
        success: true,
        data: menuItem,
      });
    } catch (error) {
      console.error('Get menu item error:', error);
      return NextResponse.json(
        { error: 'Failed to fetch menu item' },
        { status: 500 }
      );
    }
  }
);

// PATCH /api/admin/menu/items/[id] - Update menu item
export const PATCH = withVendor<{ params: Promise<{ id: string }> }>(
  { capability: 'menu:availability' },
  async (request: NextRequest, { db, can }, context) => {
    try {
      if (!context?.params) {
        return NextResponse.json(
          { error: 'Menu item ID is required' },
          { status: 400 }
        );
      }

      const { id } = await context.params;
      const body = await request.json();
      const validatedData = menuItemSchema.parse(body);

      // Floor staff hold `menu:availability`, not `menu:write` — marking a
      // dish sold out is the day-to-day; renaming it or changing its price is
      // not. The route is gated on the lesser capability so staff can reach
      // it, and the rest of the payload is refused here rather than silently
      // dropped: a staff member who edits a price and is told nothing would
      // reasonably believe it took.
      if (!can('menu:write')) {
        const restricted = Object.keys(validatedData).filter(
          field => field !== 'status'
        );
        if (restricted.length > 0) {
          return NextResponse.json(
            {
              error: 'You can change availability, but not the item itself',
              required: ['menu:write'],
              fields: restricted,
            },
            { status: 403 }
          );
        }
      }

      // Check if menu item exists and belongs to vendor
      const existingItem = await db.menuItem.findFirst({
        where: {
          id,
        },
        include: {
          customizations: {
            include: {
              options: true,
            },
          },
        },
      });

      if (!existingItem) {
        return NextResponse.json(
          { error: 'Menu item not found' },
          { status: 404 }
        );
      }

      // A moved item must land in a category owned by the same vendor.
      if (validatedData.categoryId) {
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
      }

      // Apply the customization replacement and the item update atomically so
      // a mid-update failure can never leave the item without its options.
      const updatedItem = await db.$transaction(
        async (tx: Prisma.TransactionClient) => {
          // Replace customizations (delete-then-recreate) inside the transaction.
          if (validatedData.customizations) {
            await tx.customization.deleteMany({
              where: { menuItemId: id },
            });

            // Create each customization with its options nested, so options are
            // always attached to the correct parent (no index correlation).
            for (const custom of validatedData.customizations) {
              await tx.customization.create({
                data: {
                  menuItemId: id,
                  name: custom.name,
                  type: custom.type.toUpperCase() as
                    | 'RADIO'
                    | 'CHECKBOX'
                    | 'TEXT',
                  required: custom.required,
                  maxSelections: custom.maxSelections,
                  ...(custom.options.length > 0 && {
                    options: {
                      create: custom.options.map(option => ({
                        name: option.name,
                        priceModifier: option.priceModifier,
                        isAvailable: option.isAvailable,
                      })),
                    },
                  }),
                },
              });
            }
          }

          // Update menu item basic fields
          return tx.menuItem.update({
            where: { id },
            data: {
              ...(validatedData.name && { name: validatedData.name }),
              ...(validatedData.description && {
                description: validatedData.description,
              }),
              ...(validatedData.basePrice !== undefined && {
                basePrice: validatedData.basePrice,
              }),
              ...(validatedData.categoryId && {
                categoryId: validatedData.categoryId,
              }),
              ...(validatedData.status && { status: validatedData.status }),
              ...(validatedData.image !== undefined && {
                image: validatedData.image,
              }),
              ...(validatedData.tags && {
                tags: JSON.stringify(validatedData.tags),
              }),
              ...(validatedData.chefNotes !== undefined && {
                chefNotes: validatedData.chefNotes,
              }),
              ...(validatedData.preparationTime !== undefined && {
                preparationTime: validatedData.preparationTime,
              }),
              ...(validatedData.allergens && {
                allergens: validatedData.allergens,
              }),
              ...(validatedData.seoTitle !== undefined && {
                seoTitle: validatedData.seoTitle,
              }),
              ...(validatedData.seoDescription !== undefined && {
                seoDescription: validatedData.seoDescription,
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
        }
      );

      return sendData<MenuItemStatusChange>(
        updatedItem,
        'Menu item updated successfully'
      );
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

      console.error('Update menu item error:', error);
      return NextResponse.json(
        { error: 'Failed to update menu item' },
        { status: 500 }
      );
    }
  }
);

// DELETE /api/admin/menu/items/[id] - Delete menu item
export const DELETE = withVendor<{ params: Promise<{ id: string }> }>(
  { capability: 'menu:write' },
  async (request: NextRequest, { db }, context) => {
    try {
      if (!context?.params) {
        return NextResponse.json(
          { error: 'Menu item ID is required' },
          { status: 400 }
        );
      }

      const { id } = await context.params;

      // Check if menu item exists and belongs to vendor
      const existingItem = await db.menuItem.findFirst({
        where: {
          id,
        },
      });

      if (!existingItem) {
        return NextResponse.json(
          { error: 'Menu item not found' },
          { status: 404 }
        );
      }

      // Delete menu item (cascades to customizations)
      await db.menuItem.delete({
        where: { id },
      });

      return NextResponse.json({
        success: true,
        message: 'Menu item deleted successfully',
      });
    } catch (error) {
      console.error('Delete menu item error:', error);
      return NextResponse.json(
        { error: 'Failed to delete menu item' },
        { status: 500 }
      );
    }
  }
);
