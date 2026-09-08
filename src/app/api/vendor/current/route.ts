import { NextResponse } from 'next/server';
import { getCurrentVendor } from '@/lib/vendor-context';

/**
 * GET /api/vendor/current - Get current vendor information
 * This is accessible to all users (authenticated or not) for displaying branding
 */
export async function GET() {
  try {
    const vendor = await getCurrentVendor();

    if (!vendor) {
      return NextResponse.json({ error: 'Vendor not found' }, { status: 404 });
    }

    // Return vendor information (excluding sensitive data)
    return NextResponse.json({
      success: true,
      data: {
        id: vendor.id,
        name: vendor.name,
        subdomain: vendor.subdomain,
        logo: vendor.logo,
        primaryColor: vendor.primaryColor,
        secondaryColor: vendor.secondaryColor,
        accentColor: vendor.accentColor,
        businessEmail: vendor.businessEmail,
        businessPhone: vendor.businessPhone,
        description: vendor.description,
        // Don't expose plan, status, billing info to public
      },
    });
  } catch (error) {
    console.error('Get current vendor error:', error);
    return NextResponse.json(
      { error: 'Failed to fetch vendor' },
      { status: 500 }
    );
  }
}
