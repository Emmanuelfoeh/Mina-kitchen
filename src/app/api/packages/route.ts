import { withVendor } from '@/lib/request-context';
import { NextResponse } from 'next/server';

export const GET = withVendor({}, async (_request, { db }) => {
  try {
    // Fetch active packages from database
    const packages = await db.package.findMany({
      where: { isActive: true },
      take: 100,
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
    const transformedPackages = packages.map(pkg => ({
      ...pkg,
      type: pkg.type.toLowerCase() as 'daily' | 'weekly' | 'monthly',
      features:
        typeof pkg.features === 'string'
          ? JSON.parse(pkg.features)
          : pkg.features,
      includedItems: pkg.includedItems.map(item => ({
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
});
