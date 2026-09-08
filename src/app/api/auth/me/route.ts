import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { db } from '@/lib/db';

export async function GET(request: NextRequest) {
  try {
    const authUser = await getAuthUser(request);

    if (!authUser) {
      return NextResponse.json(
        { success: false, error: 'Not authenticated' },
        { status: 401 }
      );
    }

    // getAuthUser returns a narrow projection for authorization decisions. The
    // client store rehydrates the full profile from this endpoint, so re-read
    // the user with its addresses — without them the checkout address picker
    // comes up empty for a returning customer.
    const user = await db.user.findUnique({
      where: { id: authUser.id },
      select: {
        id: true,
        email: true,
        name: true,
        phone: true,
        role: true,
        vendorId: true,
        createdAt: true,
        updatedAt: true,
        addresses: true,
      },
    });

    if (!user) {
      return NextResponse.json(
        { success: false, error: 'Not authenticated' },
        { status: 401 }
      );
    }

    // `data` is the user itself — the client store reads `result.data` directly.
    // `impersonation` sits beside it rather than inside: it describes the
    // *session*, not the person, and the banner is the only thing that reads
    // it. Never includes anything that would let the vendor's own UI act on
    // the platform admin's behalf.
    return NextResponse.json({
      success: true,
      data: user,
      impersonation: authUser.impersonation
        ? {
            actorEmail: authUser.impersonation.actorEmail,
            write: authUser.impersonation.write,
          }
        : null,
    });
  } catch (error) {
    console.error('Auth me error:', error);
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    );
  }
}
