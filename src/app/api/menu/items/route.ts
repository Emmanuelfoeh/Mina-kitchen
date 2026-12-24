import { withVendor } from '@/lib/request-context';
import { orderableDishes } from '@/lib/menu-status';
import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';

export const GET = withVendor({}, async (request: NextRequest, { db }) => {
  try {
    const { searchParams } = new URL(request.url);
    const category = searchParams.get('category');
    const search = searchParams.get('search');

    // This is the public storefront: it only ever serves what can be ordered. Status
    // filtering is an admin concern and lives on /api/admin/menu/items — taking
    // it from the query string here let anyone read deactivated items.
    const where: Prisma.MenuItemWhereInput = orderableDishes();

    // Filter by category if specified
    if (category && category !== 'all') {
      where.category = {
        name: {
          equals: category,
          mode: 'insensitive',
        },
      };
    }

    // Add search filter if specified
    if (search) {
      where.OR = [
        {
          name: {
            contains: search,
            mode: 'insensitive',
          },
        },
        {
          description: {
            contains: search,
            mode: 'insensitive',
          },
        },
      ];
    }

    const menuItems = await db.menuItem.findMany({
      where,
      include: {
        category: true,
        customizations: {
          include: {
            options: true,
          },
        },
      },
      orderBy: [{ category: { displayOrder: 'asc' } }, { name: 'asc' }],
    });

    // Transform the data to match the expected format
    const transformedItems = menuItems.map(item => ({
      ...item,
      basePrice: item.basePrice,
      image: item.image || '/placeholder-food.svg',
      images: item.image ? [item.image] : ['/placeholder-food.svg'],
      tags: item.tags ? JSON.parse(item.tags) : [],
      slug: item.slug,
      customizations: item.customizations.map(customization => ({
        ...customization,
        type: customization.type.toLowerCase() as 'radio' | 'checkbox' | 'text',
        // isAvailable comes from the row — an admin marking an option sold out
        // has to reach the storefront.
        options: customization.options,
      })),
    }));

    return NextResponse.json({
      success: true,
      data: transformedItems,
    });
  } catch (error) {
    console.error('Error fetching menu items:', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to fetch menu items',
      },
      { status: 500 }
    );
  }
});
