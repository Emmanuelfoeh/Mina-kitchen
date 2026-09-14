import { NextRequest, NextResponse } from 'next/server';
import { NotificationService } from '@/lib/notifications';
import {
  SecurityMiddleware,
  SecurityHeaders,
  InputSanitizer,
} from '@/lib/security';
import { getAuthUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { getCurrentVendorId } from '@/lib/vendor-context';
import { safeCurrency } from '@/lib/money';
import {
  assertWithinPlan,
  PlanLimitError,
  recordUsage,
} from '@/lib/plan-limits';
import {
  priceOrderLines,
  computeTotals,
  PricingError,
  fromCents,
  MAX_LINE_QUANTITY,
} from '@/lib/pricing';
import { generateOrderNumber } from '@/lib/validations';
import { z } from 'zod';
import { logger } from '@/lib/logger';

/**
 * The order input surface: only what the client legitimately knows.
 *
 * Deliberately absent: `customerId` (taken from the session), every price, and
 * the order totals. Those are resolved server-side by `@/lib/pricing`, so a
 * tampered body can change what is ordered but never what it costs.
 */
const createOrderSchema = z.object({
  items: z
    .array(
      z.object({
        menuItemId: z.string().min(1, 'Menu item ID is required'),
        quantity: z
          .number()
          .int()
          .positive('Quantity must be a positive integer')
          .max(MAX_LINE_QUANTITY, 'Quantity too high'),
        customizations: z
          .array(
            z.object({
              customizationId: z
                .string()
                .min(1, 'Customization ID is required'),
              optionIds: z
                .array(z.string().min(1, 'Option ID is required'))
                .max(20, 'Too many options')
                .optional()
                .default([]),
              textValue: z
                .string()
                .max(200, 'Text value too long')
                .transform(InputSanitizer.sanitizeString)
                .optional(),
            })
          )
          .max(20, 'Too many customizations')
          .default([]),
        specialInstructions: z
          .union([
            z
              .string()
              .max(
                200,
                'Special instructions must be less than 200 characters'
              ),
            z.null(),
          ])
          .optional()
          .transform(val =>
            val && typeof val === 'string'
              ? InputSanitizer.sanitizeString(val)
              : val
          ),
      })
    )
    .min(1, 'At least one item is required')
    .max(50, 'Too many items in order'),
  deliveryType: z
    .enum(['DELIVERY', 'PICKUP'])
    .or(z.enum(['delivery', 'pickup']))
    .transform(val => {
      // Handle both uppercase and lowercase values
      return val.toUpperCase() as 'DELIVERY' | 'PICKUP';
    }),
  deliveryAddressId: z.string().min(1).optional(),
  scheduledFor: z.iso.datetime().optional(),
  specialInstructions: z
    .union([z.string().max(500, 'Special instructions too long'), z.null()])
    .optional()
    .transform(val =>
      val && typeof val === 'string' ? InputSanitizer.sanitizeString(val) : val
    ),
});

/** How many times to retry a colliding order number before giving up. */
const ORDER_NUMBER_ATTEMPTS = 5;

/**
 * True when a write failed because the generated order number was already
 * taken for this vendor (`@@unique([vendorId, orderNumber])`).
 */
function isUniqueOrderNumberConflict(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  if (code !== 'P2002') return false;

  const target = (error as { meta?: { target?: unknown } }).meta?.target;
  const fields = Array.isArray(target) ? target.map(String) : [String(target)];
  return fields.some(field => field.toLowerCase().includes('ordernumber'));
}

export async function POST(request: NextRequest) {
  try {
    // Validate request with rate limiting and security checks
    const validation = await SecurityMiddleware.validateRequest(request, {
      rateLimit: { maxRequests: 20, windowMs: 15 * 60 * 1000 }, // 20 orders per 15 minutes
      requireAuth: true,
    });

    if (!validation.valid) {
      const response = NextResponse.json(
        { error: validation.error },
        { status: validation.error === 'Rate limit exceeded' ? 429 : 401 }
      );

      if (validation.headers) {
        Object.entries(validation.headers).forEach(([key, value]) => {
          response.headers.set(key, value);
        });
      }

      return SecurityHeaders.applyHeaders(response);
    }

    const vendorId = await getCurrentVendorId();
    if (!vendorId) {
      return SecurityHeaders.applyHeaders(
        NextResponse.json({ error: 'Vendor not found' }, { status: 404 })
      );
    }

    const body = await request.json();

    // Validate and sanitize input
    const validatedData = createOrderSchema.parse(body);

    // Order creation requires authentication (fail closed). Checkout is an
    // authenticated flow — the cart routes already require a logged-in user.
    const authUser = await getAuthUser(request);
    if (!authUser) {
      return SecurityHeaders.applyHeaders(
        NextResponse.json(
          { success: false, error: 'Authentication required' },
          { status: 401 }
        )
      );
    }

    // The order is always placed for the authenticated user. Taking the
    // customer from the session rather than the body removes the possibility
    // of ordering on someone else's account entirely.
    const customerId = authUser.id;

    const customer = await db.user.findFirst({
      where: { id: customerId },
      include: { addresses: true },
    });

    if (!customer) {
      return SecurityHeaders.applyHeaders(
        NextResponse.json(
          { success: false, error: 'Invalid customer' },
          { status: 400 }
        )
      );
    }

    // Verify delivery address if provided
    let deliveryAddress = null;
    if (validatedData.deliveryAddressId) {
      deliveryAddress = customer.addresses.find(
        addr => addr.id === validatedData.deliveryAddressId
      );

      if (!deliveryAddress) {
        return SecurityHeaders.applyHeaders(
          NextResponse.json(
            { success: false, error: 'Delivery address not found' },
            { status: 404 }
          )
        );
      }
    }

    // Validate delivery address requirement
    if (
      validatedData.deliveryType === 'DELIVERY' &&
      !validatedData.deliveryAddressId
    ) {
      return SecurityHeaders.applyHeaders(
        NextResponse.json(
          {
            success: false,
            error: 'Delivery address is required for delivery orders',
          },
          { status: 400 }
        )
      );
    }

    const scheduledFor = validatedData.scheduledFor
      ? new Date(validatedData.scheduledFor)
      : null;

    // Validate scheduled time is in the future
    if (scheduledFor && scheduledFor <= new Date()) {
      return SecurityHeaders.applyHeaders(
        NextResponse.json(
          { success: false, error: 'Scheduled time must be in the future' },
          { status: 400 }
        )
      );
    }

    // Resolve every price from the database. This also validates the items and
    // their customizations — an unpriceable line throws PricingError, which the
    // catch below turns into a 400 naming what was wrong.
    const lines = await priceOrderLines({
      vendorId,
      items: validatedData.items.map(item => ({
        menuItemId: item.menuItemId,
        quantity: item.quantity,
        customizations: item.customizations,
      })),
    });

    const totals = computeTotals({
      lines,
      deliveryType: validatedData.deliveryType,
    });

    // Read before the order is assembled: it supplies both the plan the
    // allowance is checked against and the currency stamped onto the order.
    const vendorRecord = await db.vendor.findUnique({
      where: { id: vendorId },
      select: { id: true, plan: true, settings: true, currency: true },
    });
    const vendorCurrency = safeCurrency(vendorRecord?.currency);

    const orderData = {
      vendorId,
      customerId,
      subtotal: fromCents(totals.subtotalCents),
      tax: fromCents(totals.taxCents),
      deliveryFee: fromCents(totals.deliveryFeeCents),
      tip: 0, // TODO: Add tip functionality
      total: fromCents(totals.totalCents),
      // Captured now, never looked up later: an order is a record of what was
      // charged, and a vendor changing currency must not reprice their
      // customers' order history. See the note on the column.
      currency: vendorCurrency,
      status: 'PENDING' as const,
      deliveryType: validatedData.deliveryType,
      deliveryAddressId: validatedData.deliveryAddressId || null,
      scheduledFor,
      estimatedDelivery: scheduledFor
        ? new Date(scheduledFor.getTime() + 45 * 60000)
        : null, // 45 min after scheduled time
      // Manual payment model: payment is arranged out-of-band after the
      // order is placed, so it starts PENDING. Seam for a payment provider:
      // advance this to COMPLETED from a provider webhook when integrated.
      paymentStatus: 'PENDING' as const,
      specialInstructions: validatedData.specialInstructions,
      items: {
        create: lines.map((line, index) => ({
          quantity: line.quantity,
          unitPrice: fromCents(line.unitPriceCents),
          totalPrice: fromCents(line.totalPriceCents),
          customizations: JSON.stringify(line.customizations),
          specialInstructions: validatedData.items[index].specialInstructions,
          menuItem: { connect: { id: line.menuItemId } },
        })),
      },
    };

    const orderInclude = {
      items: {
        include: {
          menuItem: { select: { id: true, name: true, image: true } },
        },
      },
      customer: {
        select: { id: true, name: true, email: true, phone: true },
      },
      deliveryAddress: true,
    };

    if (vendorRecord) {
      await assertWithinPlan(vendorRecord, 'ordersPerMonth');
    }

    // Creating the order, counting it and emptying the cart is one
    // transaction: a failed order must never leave the customer with an empty
    // cart, nor spend the vendor's allowance on an order that does not exist.
    const placeOrder = () =>
      db.$transaction(async tx => {
        const created = await tx.order.create({
          data: { ...orderData, orderNumber: generateOrderNumber() },
          include: orderInclude,
        });

        await recordUsage(tx, vendorId, 'ordersPerMonth');

        await tx.cartItem.deleteMany({
          where: { cart: { userId: customerId } },
        });

        return created;
      });

    // Order numbers are unique per vendor and the generator can collide, so
    // retry on P2002 rather than failing a checkout the customer confirmed.
    let order: Awaited<ReturnType<typeof placeOrder>> | null = null;

    for (let attempt = 0; attempt < ORDER_NUMBER_ATTEMPTS; attempt++) {
      try {
        order = await placeOrder();
        break;
      } catch (error) {
        if (isUniqueOrderNumberConflict(error)) {
          continue;
        }
        throw error;
      }
    }

    if (!order) {
      return SecurityHeaders.applyHeaders(
        NextResponse.json(
          {
            success: false,
            error: 'Could not allocate an order number. Please try again.',
          },
          { status: 503 }
        )
      );
    }

    logger.info('order.created', {
      orderId: order.id,
      orderNumber: order.orderNumber,
      customerId: order.customerId,
      totalCents: totals.totalCents,
    });

    // Send order confirmation notification
    try {
      await NotificationService.sendOrderConfirmationNotification(order.id);
    } catch (notificationError) {
      console.error('Failed to send order confirmation:', notificationError);
      // Don't fail the order creation if notification fails
    }

    return SecurityHeaders.applyHeaders(
      NextResponse.json({
        success: true,
        data: order,
        message: 'Order created successfully',
      })
    );
  } catch (error) {
    // The request described something the menu doesn't allow — an item that is
    // gone, a sold-out option, a missing required choice. That's the caller's
    // to fix, and the message names what was wrong.
    // The store has hit its plan's monthly order cap. This is the vendor's
    // problem, not the diner's, so it does not name plans or prices at
    // someone trying to buy lunch.
    if (error instanceof PlanLimitError) {
      // `vendorId` is scoped to the try block above; the detail carries the
      // plan and resource, which is what triage needs here.
      logger.error('order.plan_limit_reached', { ...error.detail });
      return SecurityHeaders.applyHeaders(
        NextResponse.json(
          {
            success: false,
            error:
              'This store is not taking new orders right now. Please try again later.',
          },
          { status: 503 }
        )
      );
    }

    if (error instanceof PricingError) {
      return SecurityHeaders.applyHeaders(
        NextResponse.json(
          { success: false, error: error.message, code: error.code },
          { status: 400 }
        )
      );
    }

    console.error('Order creation error:', error);

    if (error instanceof z.ZodError) {
      return SecurityHeaders.applyHeaders(
        NextResponse.json(
          {
            success: false,
            error: 'Invalid input data',
            details: error.issues.map(issue => ({
              field: issue.path.join('.'),
              message: issue.message,
            })),
          },
          { status: 400 }
        )
      );
    }

    return SecurityHeaders.applyHeaders(
      NextResponse.json(
        {
          success: false,
          error: 'Failed to create order. Please try again.',
        },
        { status: 500 }
      )
    );
  }
}

export async function GET(request: NextRequest) {
  try {
    // Validate request with rate limiting
    const validation = await SecurityMiddleware.validateRequest(request, {
      rateLimit: { maxRequests: 100, windowMs: 15 * 60 * 1000 },
    });

    if (!validation.valid) {
      const response = NextResponse.json(
        { error: validation.error },
        { status: validation.error === 'Rate limit exceeded' ? 429 : 400 }
      );

      if (validation.headers) {
        Object.entries(validation.headers).forEach(([key, value]) => {
          response.headers.set(key, value);
        });
      }

      return SecurityHeaders.applyHeaders(response);
    }

    const vendorId = await getCurrentVendorId();
    if (!vendorId) {
      return SecurityHeaders.applyHeaders(
        NextResponse.json({ error: 'Vendor not found' }, { status: 404 })
      );
    }

    const { searchParams } = new URL(request.url);
    const customerId = searchParams.get('customerId');
    const orderId = searchParams.get('orderId');

    // Validate input parameters
    if (orderId) {
      // Validate orderId format
      if (!/^[a-zA-Z0-9_-]+$/.test(orderId)) {
        return SecurityHeaders.applyHeaders(
          NextResponse.json(
            { success: false, error: 'Invalid order ID format' },
            { status: 400 }
          )
        );
      }

      // An order carries the customer's name, email, phone and delivery
      // address, so reading one requires being that customer or an admin.
      const authUser = await getAuthUser(request);
      if (!authUser) {
        return SecurityHeaders.applyHeaders(
          NextResponse.json(
            { success: false, error: 'Unauthorized' },
            { status: 401 }
          )
        );
      }

      // Get specific order
      const order = await db.order.findFirst({
        where: { id: orderId },
        include: {
          items: {
            include: {
              menuItem: {
                select: {
                  id: true,
                  name: true,
                  image: true,
                },
              },
            },
          },
          customer: {
            select: {
              id: true,
              name: true,
              email: true,
              phone: true,
            },
          },
          deliveryAddress: true,
        },
      });

      // Answer 404 rather than 403 for someone else's order, so the endpoint
      // can't be used to confirm which order ids exist.
      const isOrderAdmin =
        authUser.role === 'VENDOR_OWNER' || authUser.role === 'PLATFORM_ADMIN';
      if (!order || (!isOrderAdmin && order.customerId !== authUser.id)) {
        return SecurityHeaders.applyHeaders(
          NextResponse.json(
            { success: false, error: 'Order not found' },
            { status: 404 }
          )
        );
      }

      return SecurityHeaders.applyHeaders(
        NextResponse.json({
          success: true,
          data: order,
        })
      );
    }

    if (customerId) {
      // Validate customerId format
      if (!/^[a-zA-Z0-9_-]+$/.test(customerId)) {
        return SecurityHeaders.applyHeaders(
          NextResponse.json(
            { success: false, error: 'Invalid customer ID format' },
            { status: 400 }
          )
        );
      }

      // Prevent enumerating arbitrary customers: require authenticated user
      // who either owns the customer record or is an admin.
      const authUser = await getAuthUser(request);
      if (!authUser) {
        return SecurityHeaders.applyHeaders(
          NextResponse.json(
            { success: false, error: 'Unauthorized' },
            { status: 401 }
          )
        );
      }
      const isAdmin =
        authUser.role === 'VENDOR_OWNER' || authUser.role === 'PLATFORM_ADMIN';
      if (!isAdmin && authUser.id !== customerId) {
        return SecurityHeaders.applyHeaders(
          NextResponse.json(
            { success: false, error: 'Forbidden' },
            { status: 403 }
          )
        );
      }

      // Get customer orders with pagination
      const page = Math.max(1, parseInt(searchParams.get('page') || '1'));
      const limit = Math.min(
        50,
        Math.max(1, parseInt(searchParams.get('limit') || '10'))
      );
      const skip = (page - 1) * limit;

      const [orders, totalCount] = await Promise.all([
        db.order.findMany({
          where: { customerId },
          include: {
            items: {
              include: {
                menuItem: {
                  select: {
                    id: true,
                    name: true,
                    image: true,
                  },
                },
              },
            },
            deliveryAddress: true,
          },
          orderBy: { createdAt: 'desc' },
          skip,
          take: limit,
        }),
        db.order.count({
          where: { customerId },
        }),
      ]);

      return SecurityHeaders.applyHeaders(
        NextResponse.json({
          success: true,
          data: {
            orders,
            pagination: {
              page,
              limit,
              total: totalCount,
              pages: Math.ceil(totalCount / limit),
            },
          },
        })
      );
    }

    return SecurityHeaders.applyHeaders(
      NextResponse.json(
        { success: false, error: 'Missing required parameters' },
        { status: 400 }
      )
    );
  } catch (error) {
    console.error('Order fetch error:', error);

    return SecurityHeaders.applyHeaders(
      NextResponse.json(
        {
          success: false,
          error: 'Failed to fetch orders',
        },
        { status: 500 }
      )
    );
  }
}
