import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { requirePlatformAdmin } from '@/lib/auth';
import { AuditAction, recordAudit } from '@/lib/audit';
import { db } from '@/lib/db';
import { z } from 'zod';
import {
  parsePagination,
  paginationMeta,
  safeJsonParse,
} from '@/lib/query-params';

/**
 * Subdomains the platform needs for itself, or that would break mail and TLS
 * for the apex domain if a vendor claimed them.
 */
const RESERVED_SUBDOMAINS = new Set([
  'www',
  'api',
  'admin',
  'app',
  'mail',
  'smtp',
  'imap',
  'pop',
  'ftp',
  'ns',
  'ns1',
  'ns2',
  'mx',
  'cdn',
  'static',
  'assets',
  'blog',
  'help',
  'support',
  'status',
  'docs',
  'dashboard',
  'billing',
  'account',
  'accounts',
  'auth',
  'login',
  'test',
  'staging',
  'dev',
  'default',
]);

/** #rrggbb only — the value is written into a CSS custom property. */
const hexColor = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Must be a hex colour like #FF6B35');

const vendorSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  subdomain: z
    .string()
    .min(3, 'Subdomain must be at least 3 characters')
    .max(63, 'Subdomain too long')
    .regex(
      /^[a-z0-9-]+$/,
      'Subdomain can only contain lowercase letters, numbers, and hyphens'
    )
    .refine(value => !value.startsWith('-') && !value.endsWith('-'), {
      message: 'Subdomain cannot start or end with a hyphen',
    })
    .refine(value => !RESERVED_SUBDOMAINS.has(value), {
      message: 'That subdomain is reserved',
    }),
  customDomain: z
    .string()
    .regex(
      /^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)+$/i,
      'Must be a hostname like shop.example.com'
    )
    .optional(),
  logo: z.string().url('Logo must be a URL').optional(),
  primaryColor: hexColor.default('#FF6B35'),
  secondaryColor: hexColor.default('#004E89'),
  accentColor: hexColor.default('#F7931E'),
  businessEmail: z.string().email('Invalid email'),
  businessPhone: z.string().min(1, 'Phone is required'),
  description: z.string().optional(),
  plan: z
    .enum(['TRIAL', 'STARTER', 'PROFESSIONAL', 'ENTERPRISE'])
    .default('STARTER'),
  status: z
    .enum(['TRIAL', 'ACTIVE', 'SUSPENDED', 'CANCELLED'])
    .default('TRIAL'),
  billingCycle: z.enum(['MONTHLY', 'ANNUAL']).default('MONTHLY'),
  settings: z.record(z.string(), z.any()).default({}),
});

// GET /api/admin/vendors - List all vendors (Super Admin only)
export const GET = requirePlatformAdmin(async (request: NextRequest) => {
  try {
    const { searchParams } = new URL(request.url);
    const pagination = parsePagination(searchParams, 20);
    const { limit, skip } = pagination;
    const search = searchParams.get('search') || '';
    const status = searchParams.get('status') || '';
    const plan = searchParams.get('plan') || '';

    // Build where clause
    const where: Prisma.VendorWhereInput = {};

    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { subdomain: { contains: search, mode: 'insensitive' } },
        { businessEmail: { contains: search, mode: 'insensitive' } },
      ];
    }

    if (status && status !== 'all') {
      where.status = status as Prisma.VendorWhereInput['status'];
    }

    if (plan && plan !== 'all') {
      where.plan = plan as Prisma.VendorWhereInput['plan'];
    }

    const [vendors, totalCount] = await Promise.all([
      db.vendor.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          _count: {
            select: {
              users: true,
              menuItems: true,
              orders: true,
            },
          },
        },
      }),
      db.vendor.count({ where }),
    ]);

    return NextResponse.json({
      success: true,
      data: {
        vendors: vendors.map(vendor => ({
          ...vendor,
          settings: safeJsonParse(vendor.settings, {}),
        })),
        pagination: paginationMeta(pagination, totalCount),
      },
    });
  } catch (error) {
    console.error('Get vendors error:', error);
    return NextResponse.json(
      { error: 'Failed to fetch vendors' },
      { status: 500 }
    );
  }
});

// POST /api/admin/vendors - Create new vendor (Super Admin only)
export const POST = requirePlatformAdmin(
  async (request: NextRequest, actor) => {
    try {
      const body = await request.json();
      const validatedData = vendorSchema.parse(body);

      // Check if subdomain already exists
      const existingVendor = await db.vendor.findUnique({
        where: { subdomain: validatedData.subdomain },
      });

      if (existingVendor) {
        return NextResponse.json(
          { error: 'Subdomain already exists' },
          { status: 400 }
        );
      }

      // Check custom domain if provided
      if (validatedData.customDomain) {
        const existingDomain = await db.vendor.findUnique({
          where: { customDomain: validatedData.customDomain },
        });

        if (existingDomain) {
          return NextResponse.json(
            { error: 'Custom domain already in use' },
            { status: 400 }
          );
        }
      }

      // Set trial end date if status is TRIAL (30 days)
      const trialEndsAt =
        validatedData.status === 'TRIAL'
          ? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
          : undefined;

      // Create vendor
      const vendor = await db.vendor.create({
        data: {
          ...validatedData,
          customDomain: validatedData.customDomain || null,
          logo: validatedData.logo || null,
          description: validatedData.description || null,
          trialEndsAt,
          settings: JSON.stringify(validatedData.settings),
        },
      });

      await recordAudit({
        action: AuditAction.VendorCreated,
        actor,
        request,
        vendor: { id: vendor.id, subdomain: vendor.subdomain },
        target: { type: 'Vendor', id: vendor.id, label: vendor.name },
        after: {
          name: vendor.name,
          subdomain: vendor.subdomain,
          customDomain: vendor.customDomain,
          plan: vendor.plan,
          status: vendor.status,
          businessEmail: vendor.businessEmail,
        },
      });

      return NextResponse.json({
        success: true,
        data: {
          ...vendor,
          settings: safeJsonParse(vendor.settings, {}),
        },
        message: 'Vendor created successfully',
      });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return NextResponse.json(
          { error: 'Validation failed', details: error.issues },
          { status: 400 }
        );
      }

      console.error('Create vendor error:', error);
      return NextResponse.json(
        { error: 'Failed to create vendor' },
        { status: 500 }
      );
    }
  }
);
