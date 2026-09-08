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

// A guest cart lives in localStorage, so everything in this payload is
// attacker-controlled. It describes *what* the guest chose; the price is
// resolved server-side. unitPrice/totalPrice used to be accepted here and
// written straight to the row.
const syncCartSchema = z.object({
  items: z
    .array(
      z.object({
        menuItemId: z.string().min(1),
        quantity: z.number().int().min(1).max(MAX_LINE_QUANTITY),
        selectedCustomizations: z
          .array(
            z.object({
              customizationId: z.string().min(1),
              optionIds: z.array(z.string().min(1)).max(20).optional(),
              textValue: z.string().max(200).optional(),
            })
          )
          .max(20)
          .default([]),
        specialInstructions: z.string().max(200).nullable().optional(),
      })
    )
    .max(50),
});

// POST /api/cart/sync - Sync local cart with server (for guest -> user conversion)
export const POST = withVendor(
  { auth: 'required' },
  async (request: NextRequest, { db, vendor, user }) => {
    try {
      const body = await request.json();
      const validatedData = syncCartSchema.parse(body);

      // Get or create user's cart
      let cart = await db.cart.findUnique({
        where: { userId: user.id },
        include: {
          items: true,
        },
      });

      if (!cart) {
        cart = await db.cart.create({
          data: { userId: user.id, vendorId: vendor.id },
          include: {
            items: true,
          },
        });
      }

      // Price every incoming line from the database in one pass. A guest cart
      // can legitimately go stale — an item sold out or was withdrawn while they
      // browsed — so an unpriceable line is dropped rather than failing the whole
      // sync and stranding the customer at login.
      const priced = await Promise.all(
        validatedData.items.map(async localItem => {
          try {
            const [line] = await priceOrderLines({
              vendorId: vendor.id,
              items: [
                {
                  menuItemId: localItem.menuItemId,
                  quantity: localItem.quantity,
                  customizations: localItem.selectedCustomizations,
                },
              ],
            });
            return { localItem, line };
          } catch (error) {
            if (error instanceof PricingError) {
              return null;
            }
            throw error;
          }
        })
      );

      // If user already has items in cart, we need to merge
      const existingItems = cart.items;
      const itemsToAdd = [];
      const itemsToUpdate = [];
      const droppedCount = priced.filter(p => p === null).length;

      for (const entry of priced) {
        if (!entry) continue;
        const { localItem, line } = entry;
        const selectionKey = customizationKey(line.customizations);

        // Check if item with same customizations exists
        const existingItem = existingItems.find(item => {
          const itemCustomizations = item.selectedCustomizations
            ? JSON.parse(item.selectedCustomizations)
            : [];

          return (
            item.menuItemId === localItem.menuItemId &&
            customizationKey(itemCustomizations) === selectionKey
          );
        });

        if (existingItem) {
          // Merge quantities, without exceeding the per-line ceiling
          const mergedQuantity = Math.min(
            existingItem.quantity + localItem.quantity,
            MAX_LINE_QUANTITY
          );
          itemsToUpdate.push({
            id: existingItem.id,
            quantity: mergedQuantity,
            unitPrice: fromCents(line.unitPriceCents),
            totalPrice: fromCents(line.unitPriceCents * mergedQuantity),
            specialInstructions:
              localItem.specialInstructions || existingItem.specialInstructions,
          });
        } else {
          // Add new item
          itemsToAdd.push({
            cartId: cart.id,
            menuItemId: localItem.menuItemId,
            quantity: line.quantity,
            unitPrice: fromCents(line.unitPriceCents),
            totalPrice: fromCents(line.totalPriceCents),
            selectedCustomizations: JSON.stringify(line.customizations),
            specialInstructions: localItem.specialInstructions,
          });
        }
      }

      // Perform database operations
      const operations = [];

      // Update existing items
      for (const update of itemsToUpdate) {
        operations.push(
          db.cartItem.update({
            where: { id: update.id },
            data: {
              quantity: update.quantity,
              unitPrice: update.unitPrice,
              totalPrice: update.totalPrice,
              specialInstructions: update.specialInstructions,
            },
          })
        );
      }

      // Add new items
      if (itemsToAdd.length > 0) {
        operations.push(
          db.cartItem.createMany({
            data: itemsToAdd,
          })
        );
      }

      // Execute all operations atomically so a partial merge can't corrupt the cart
      if (operations.length > 0) {
        await db.$transaction(operations);
      }

      // Fetch updated cart
      const updatedCart = await db.cart.findUnique({
        where: { userId: user.id },
        include: {
          items: {
            include: {
              menuItem: {
                include: {
                  category: true,
                },
              },
            },
            orderBy: { createdAt: 'asc' },
          },
        },
      });

      if (!updatedCart) {
        throw new Error('Failed to fetch updated cart');
      }

      // Transform cart items
      const transformedItems = updatedCart.items.map(item => ({
        id: item.id,
        menuItemId: item.menuItemId,
        name: item.menuItem.name,
        image: item.menuItem.image,
        quantity: item.quantity,
        selectedCustomizations: item.selectedCustomizations
          ? JSON.parse(item.selectedCustomizations)
          : [],
        specialInstructions: item.specialInstructions,
        unitPrice: item.unitPrice,
        totalPrice: item.totalPrice,
      }));

      const totalItems = updatedCart.items.reduce(
        (sum, item) => sum + item.quantity,
        0
      );
      const subtotal = updatedCart.items.reduce(
        (sum, item) => sum + Number(item.totalPrice),
        0
      );

      return Response.json({
        success: true,
        data: {
          id: updatedCart.id,
          items: transformedItems,
          totalItems,
          subtotal,
          droppedCount,
        },
        message:
          droppedCount > 0
            ? `Cart synced. ${droppedCount} item${droppedCount === 1 ? '' : 's'} ${droppedCount === 1 ? 'is' : 'are'} no longer available and ${droppedCount === 1 ? 'was' : 'were'} removed.`
            : 'Cart synced successfully',
      });
    } catch (error) {
      console.error('Error syncing cart:', error);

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
        { success: false, error: 'Failed to sync cart' },
        { status: 500 }
      );
    }
  }
);
