import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getCurrentTenantId } from '@/lib/tenant-context';

export async function GET() {
  try {
    const tenantId = await getCurrentTenantId();
    if (!tenantId) {
      return NextResponse.json(
        { success: false, error: 'Tenant not found' },
        { status: 404 }
      );
    }

    // Fetch active packages for this tenant
    const packages = await db.package.findMany({
      where: { tenantId, isActive: true },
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
    });

    // Transform packages to match frontend expectations
    const transformedPackages = packages.map((pkg: any) => ({
      ...pkg,
      type: pkg.type.toLowerCase() as 'daily' | 'weekly' | 'monthly',
      features:
        typeof pkg.features === 'string'
          ? JSON.parse(pkg.features)
          : pkg.features,
      includedItems: pkg.includedItems.map((item: any) => ({
        menuItemId: item.menuItemId,
        quantity: item.quantity,
        includedCustomizations:
          typeof item.includedCustomizations === 'string'
            ? JSON.parse(item.includedCustomizations)
            : item.includedCustomizations,
      })),
    }));

    return NextResponse.json({
      success: true,
      data: transformedPackages,
    });
  } catch (error) {
    console.error('Error fetching packages:', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to fetch packages',
      },
      { status: 500 }
    );
  }
}
