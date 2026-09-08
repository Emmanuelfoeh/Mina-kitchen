import { withVendor } from '@/lib/request-context';
import { NextRequest } from 'next/server';
import {
  priceOrderLines,
  PricingError,
  customizationKey,
  fromCents,
  MAX_LINE_QUANTITY,
} from '@/lib/pricing';
import { z } from 'zod';

const customizationSelectionSchema = z.object({
  customizationId: z.string().min(1),
  optionIds: z.array(z.string().min(1)).max(20).optional().default([]),
  textValue: z.string().max(200).optional(),
});

const addItemSchema = z.object({
  menuItemId: z.string().min(1),
  quantity: z.number().int().min(1).max(MAX_LINE_QUANTITY),
  selectedCustomizations: z
    .array(customizationSelectionSchema)
    .max(20)
    .optional()
    .default([]),
  specialInstructions: z.string().max(200).nullable().optional(),
});

// POST /api/cart/items - Add item to cart
export const POST = withVendor(
  { auth: 'required' },
  async (request: NextRequest, { db, vendor, user }) => {
    try {
      const body = await request.json();
      const validatedData = addItemSchema.parse(body);

      // Price the line from the database. This validates the item and every
      // selected option as a side effect — a price is only produced for a
      // selection the menu actually allows.
      const [line] = await priceOrderLines({
        vendorId: vendor.id,
        items: [
          {
            menuItemId: validatedData.menuItemId,
            quantity: validatedData.quantity,
            customizations: validatedData.selectedCustomizations,
          },
        ],
      });

      const unitPrice = fromCents(line.unitPriceCents);
      const totalPrice = fromCents(line.totalPriceCents);

      // Get or create user's cart
      let cart = await db.cart.findUnique({
        where: { userId: user.id },
      });

      if (!cart) {
        cart = await db.cart.create({
          data: { userId: user.id, vendorId: vendor.id },
        });
      }

      // Check if item with same customizations already exists
      const existingItems = await db.cartItem.findMany({
        where: {
          cartId: cart.id,
          menuItemId: validatedData.menuItemId,
        },
      });

      // Both sides of this comparison are server-normalized (the stored value was
      // written from a priced line too), so matching is order-independent.
      const selectionKey = customizationKey(line.customizations);

      let existingItem = null;
      if (existingItems.length > 0) {
        // Find item with matching customizations
        existingItem = existingItems.find(item => {
          const itemCustomizations = item.selectedCustomizations
            ? JSON.parse(item.selectedCustomizations)
            : [];

          return customizationKey(itemCustomizations) === selectionKey;
        });
      }

      let cartItem;
      if (existingItem) {
        // Merging must not push the line past the per-line ceiling.
        const newQuantity = Math.min(
          existingItem.quantity + validatedData.quantity,
          MAX_LINE_QUANTITY
        );
        const newTotalPrice = fromCents(line.unitPriceCents * newQuantity);

        cartItem = await db.cartItem.update({
          where: { id: existingItem.id },
          data: {
            quantity: newQuantity,
            unitPrice,
            totalPrice: newTotalPrice,
            specialInstructions: validatedData.specialInstructions,
          },
          include: {
            menuItem: {
              include: {
                category: true,
              },
            },
          },
        });
      } else {
        // Create new cart item
        cartItem = await db.cartItem.create({
          data: {
            cartId: cart.id,
            menuItemId: validatedData.menuItemId,
            quantity: validatedData.quantity,
            unitPrice,
            totalPrice,
            // Persist the resolved selections — server-verified ids plus the
            // display names the cart and order summary render.
            selectedCustomizations: JSON.stringify(line.customizations),
            specialInstructions: validatedData.specialInstructions,
          },
          include: {
            menuItem: {
              include: {
                category: true,
              },
            },
          },
        });
      }

      // Transform to match frontend interface
      const transformedItem = {
        id: cartItem.id,
        menuItemId: cartItem.menuItemId,
        name: cartItem.menuItem.name,
        image: cartItem.menuItem.image,
        quantity: cartItem.quantity,
        selectedCustomizations: cartItem.selectedCustomizations
          ? JSON.parse(cartItem.selectedCustomizations)
          : [],
        specialInstructions: cartItem.specialInstructions,
        unitPrice: cartItem.unitPrice,
        totalPrice: cartItem.totalPrice,
      };

      return Response.json({
        success: true,
        data: transformedItem,
        message: existingItem ? 'Item quantity updated' : 'Item added to cart',
      });
    } catch (error) {
      // A pricing failure means the request described something the menu doesn't
      // allow — that's the caller's to fix, not a server fault.
      if (error instanceof PricingError) {
        return Response.json(
          { success: false, error: error.message, code: error.code },
          { status: 400 }
        );
      }

      console.error('Error adding item to cart:', error);

      if (error instanceof z.ZodError) {
        return Response.json(
          {
            success: false,
            error: 'Invalid request data',
            details: error.issues,
          },
          { status: 400 }
        );
      }

      return Response.json(
        { success: false, error: 'Failed to add item to cart' },
        { status: 500 }
      );
    }
  }
);
