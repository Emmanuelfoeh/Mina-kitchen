import { withVendor } from '@/lib/request-context';
import { NextResponse } from 'next/server';

export const GET = withVendor({}, async (_request, { db }) => {
  try {
    const categories = await db.menuCategory.findMany({
      where: {
        isActive: true,
      },
      orderBy: {
        displayOrder: 'asc',
      },
    });

    return NextResponse.json({
      success: true,
      data: categories,
    });
  } catch (error) {
    console.error('Error fetching categories:', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to fetch categories',
      },
      { status: 500 }
    );
  }
});
