import { NextResponse } from 'next/server';

import { sendData } from '@/lib/api-response';
import { findPackageBySlug } from '@/lib/package-view';
import { withVendor } from '@/lib/request-context';
import type { Package } from '@/types';

export const GET = withVendor<{ params: Promise<{ slug: string }> }>(
  {},
  async (_request, { db }, { params }) => {
    const pkg = await findPackageBySlug(db, (await params).slug);

    return pkg
      ? sendData<Package>(pkg)
      : NextResponse.json(
          { success: false, error: 'Package not found' },
          { status: 404 }
        );
  }
);
