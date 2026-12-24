import { NextRequest, NextResponse } from 'next/server';
import { VendorPlan, VendorStatus } from '@prisma/client';
import { assertTransition, VendorTransitionError } from '@/lib/vendor-status';
import { requirePlatformAdmin } from '@/lib/auth';
import { AuditAction, changedFields, recordAudit } from '@/lib/audit';
import { db } from '@/lib/db';
import { isLaunched } from '@/lib/launch';
import { z } from 'zod';
import { safeJsonParse } from '@/lib/query-params';
import { SUPPORTED_CURRENCIES, type SupportedCurrency } from '@/lib/money';

/** #rrggbb only — the value is written into a CSS custom property. */
const hexColor = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Must be a hex colour like #FF6B35');

const vendorUpdateSchema = z.object({
  name: z.string().min(1).optional(),
  customDomain: z
    .string()
    .regex(
      /^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)+$/i,
      'Must be a hostname like shop.example.com'
    )
    .optional(),
  logo: z.string().optional(),
  // Hex only: these are written into CSS custom properties, so an arbitrary
  // string could inject declarations, and a malformed one silently breaks the
  // vendor's theme with no error.
  primaryColor: hexColor.optional(),
  secondaryColor: hexColor.optional(),
  accentColor: hexColor.optional(),
  businessEmail: z.email().optional(),
  businessPhone: z.string().optional(),
  description: z.string().optional(),
  /**
   * The storefront currency. Settable here because changing it relabels every
   * price the vendor has entered without converting any of them — a correction
   * a platform admin makes deliberately, not something a vendor should be able
   * to do from their own settings page by accident.
   */
  currency: z
    .enum(Object.keys(SUPPORTED_CURRENCIES) as [SupportedCurrency])
    .optional(),
  plan: z.enum(VendorPlan).optional(),
  status: z.enum(VendorStatus).optional(),
  billingCycle: z.enum(['MONTHLY', 'ANNUAL']).optional(),
  settings: z.record(z.string(), z.any()).optional(),
});

// GET /api/admin/vendors/[id] - Get single vendor
export const GET = requirePlatformAdmin(
  async (
    request: NextRequest,
    user,
    context?: { params: Promise<{ id: string }> }
  ) => {
    try {
      if (!context?.params) {
        return NextResponse.json(
          { error: 'Vendor ID is required' },
          { status: 400 }
        );
      }

      const { id } = await context.params;

      const vendor = await db.vendor.findUnique({
        where: { id },
        include: {
          _count: {
            select: {
              users: true,
              menuItems: true,
              menuCategories: true,
              packages: true,
              orders: true,
            },
          },
        },
      });

      if (!vendor) {
        return NextResponse.json(
          { error: 'Vendor not found' },
          { status: 404 }
        );
      }

      return NextResponse.json({
        success: true,
        data: {
          ...vendor,
          settings: safeJsonParse(vendor.settings, {}),
        },
      });
    } catch (error) {
      console.error('Get vendor error:', error);
      return NextResponse.json(
        { error: 'Failed to fetch vendor' },
        { status: 500 }
      );
    }
  }
);

// PATCH /api/admin/vendors/[id] - Update vendor
export const PATCH = requirePlatformAdmin(
  async (
    request: NextRequest,
    actor,
    context?: { params: Promise<{ id: string }> }
  ) => {
    try {
      if (!context?.params) {
        return NextResponse.json(
          { error: 'Vendor ID is required' },
          { status: 400 }
        );
      }

      const { id } = await context.params;
      const body = await request.json();
      const validatedData = vendorUpdateSchema.parse(body);

      // Check if vendor exists
      const existingVendor = await db.vendor.findUnique({
        where: { id },
      });

      if (!existingVendor) {
        return NextResponse.json(
          { error: 'Vendor not found' },
          { status: 404 }
        );
      }

      // Check custom domain uniqueness if being updated
      if (
        validatedData.customDomain &&
        validatedData.customDomain !== existingVendor.customDomain
      ) {
        if (!isLaunched('customDomains')) {
          return NextResponse.json(
            { error: 'Custom domains are not available yet' },
            { status: 400 }
          );
        }

        const existingDomain = await db.vendor.findUnique({
          where: { customDomain: validatedData.customDomain },
        });

        if (existingDomain && existingDomain.id !== id) {
          return NextResponse.json(
            { error: 'Custom domain already in use' },
            { status: 400 }
          );
        }
      }

      // The lifecycle is a state machine, and this is the endpoint most able
      // to break it — an operator moving a cancelled vendor back to ACTIVE
      // would revive a store whose data was already cascaded away.
      if (validatedData.status) {
        assertTransition(existingVendor.status, validatedData.status);
      }

      const updatedVendor = await db.vendor.update({
        where: { id },
        data: {
          ...(validatedData.name && { name: validatedData.name }),
          ...(validatedData.customDomain !== undefined && {
            customDomain: validatedData.customDomain || null,
          }),
          ...(validatedData.logo !== undefined && {
            logo: validatedData.logo || null,
          }),
          ...(validatedData.primaryColor && {
            primaryColor: validatedData.primaryColor,
          }),
          ...(validatedData.secondaryColor && {
            secondaryColor: validatedData.secondaryColor,
          }),
          ...(validatedData.accentColor && {
            accentColor: validatedData.accentColor,
          }),
          ...(validatedData.businessEmail && {
            businessEmail: validatedData.businessEmail,
          }),
          ...(validatedData.businessPhone && {
            businessPhone: validatedData.businessPhone,
          }),
          ...(validatedData.description !== undefined && {
            description: validatedData.description || null,
          }),
          ...(validatedData.currency && { currency: validatedData.currency }),
          ...(validatedData.plan && { plan: validatedData.plan }),
          ...(validatedData.status && { status: validatedData.status }),
          ...(validatedData.billingCycle && {
            billingCycle: validatedData.billingCycle,
          }),
          ...(validatedData.settings && {
            settings: JSON.stringify(validatedData.settings),
          }),
        },
      });

      // A plan or status change is the entry an operator will go looking for
      // later, so it gets its own action name rather than hiding inside a
      // generic `vendor.updated` alongside a colour change.
      const action =
        validatedData.status && validatedData.status !== existingVendor.status
          ? AuditAction.VendorStatusChanged
          : validatedData.plan && validatedData.plan !== existingVendor.plan
            ? AuditAction.VendorPlanChanged
            : AuditAction.VendorUpdated;

      const diff = changedFields(
        existingVendor as unknown as Record<string, unknown>,
        updatedVendor as unknown as Record<string, unknown>
      );

      await recordAudit({
        action,
        actor,
        request,
        vendor: { id: updatedVendor.id, subdomain: updatedVendor.subdomain },
        target: {
          type: 'Vendor',
          id: updatedVendor.id,
          label: updatedVendor.name,
        },
        before: diff.before,
        after: diff.after,
      });

      return NextResponse.json({
        success: true,
        data: {
          ...updatedVendor,
          settings: safeJsonParse(updatedVendor.settings, {}),
        },
        message: 'Vendor updated successfully',
      });
    } catch (error) {
      if (error instanceof VendorTransitionError) {
        return NextResponse.json(
          {
            error: error.message,
            from: error.from,
            to: error.to,
            allowed: error.allowed,
          },
          { status: 409 }
        );
      }

      if (error instanceof z.ZodError) {
        return NextResponse.json(
          { error: 'Validation failed', details: error.issues },
          { status: 400 }
        );
      }

      console.error('Update vendor error:', error);
      return NextResponse.json(
        { error: 'Failed to update vendor' },
        { status: 500 }
      );
    }
  }
);

// DELETE /api/admin/vendors/[id] - Delete vendor
export const DELETE = requirePlatformAdmin(
  async (
    request: NextRequest,
    actor,
    context?: { params: Promise<{ id: string }> }
  ) => {
    try {
      if (!context?.params) {
        return NextResponse.json(
          { error: 'Vendor ID is required' },
          { status: 400 }
        );
      }

      const { id } = await context.params;

      // Prevent deleting default vendor
      const vendor = await db.vendor.findUnique({
        where: { id },
      });

      if (!vendor) {
        return NextResponse.json(
          { error: 'Vendor not found' },
          { status: 404 }
        );
      }

      if (vendor.subdomain === 'default') {
        return NextResponse.json(
          { error: 'Cannot delete the default vendor' },
          { status: 400 }
        );
      }

      // Counted before the delete, because after it there is nothing left to
      // count: the cascade takes every user, order and menu item with it. An
      // entry saying only "a vendor was deleted" would not tell anyone how
      // much went with it.
      const scale = await db.vendor.findUnique({
        where: { id },
        select: {
          _count: { select: { users: true, orders: true, menuItems: true } },
        },
      });

      await db.vendor.delete({
        where: { id },
      });

      await recordAudit({
        action: AuditAction.VendorDeleted,
        actor,
        request,
        vendor: { id: vendor.id, subdomain: vendor.subdomain },
        target: { type: 'Vendor', id: vendor.id, label: vendor.name },
        before: {
          name: vendor.name,
          subdomain: vendor.subdomain,
          customDomain: vendor.customDomain,
          plan: vendor.plan,
          status: vendor.status,
          businessEmail: vendor.businessEmail,
          cascaded: scale?._count,
        },
      });

      return NextResponse.json({
        success: true,
        message: 'Vendor deleted successfully',
      });
    } catch (error) {
      console.error('Delete vendor error:', error);
      return NextResponse.json(
        { error: 'Failed to delete vendor' },
        { status: 500 }
      );
    }
  }
);
