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
        // The host the browser is already on. Included so the client shape
        // matches what the root layout seeds the query with — a mismatch means
        // fields present on first paint vanish when this endpoint answers.
        customDomain: vendor.customDomain ?? null,
        logo: vendor.logo,
        primaryColor: vendor.primaryColor,
        secondaryColor: vendor.secondaryColor,
        accentColor: vendor.accentColor,
        businessEmail: vendor.businessEmail,
        businessPhone: vendor.businessPhone,
        description: vendor.description,
        // A diner cannot read a price without it.
        currency: vendor.currency,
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
