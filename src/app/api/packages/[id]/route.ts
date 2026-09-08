import { withVendor } from '@/lib/request-context';
import { NextResponse } from 'next/server';

export const GET = withVendor<{ params: Promise<{ id: string }> }>(
  {},
  async (request, { db }, { params }) => {
    try {
      const { id } = await params;

      const packageData = await db.package.findFirst({
        where: { id },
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

      if (!packageData) {
        return NextResponse.json(
          {
            success: false,
            error: 'Package not found',
          },
          { status: 404 }
        );
      }

      if (!packageData.isActive) {
        return NextResponse.json(
          {
            success: false,
            error: 'Package is not available',
          },
          { status: 404 }
        );
      }

      // Transform package to match frontend expectations
      const transformedPackage = {
        ...packageData,
        type: packageData.type.toLowerCase() as 'daily' | 'weekly' | 'monthly',
        features:
          typeof packageData.features === 'string'
            ? JSON.parse(packageData.features)
            : packageData.features,
        includedItems: packageData.includedItems.map(item => ({
          menuItemId: item.menuItemId,
          quantity: item.quantity,
          includedCustomizations:
            typeof item.includedCustomizations === 'string'
              ? JSON.parse(item.includedCustomizations)
              : item.includedCustomizations,
        })),
      };

      return NextResponse.json({
        success: true,
        data: transformedPackage,
      });
    } catch (error) {
      console.error('Error fetching package:', error);
      return NextResponse.json(
        {
          success: false,
          error: 'Failed to fetch package',
        },
        { status: 500 }
      );
    }
  }
);
