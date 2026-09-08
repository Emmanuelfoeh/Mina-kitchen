import { NextResponse } from 'next/server';

import { requirePlatformAdmin } from '@/lib/auth';
import { db } from '@/lib/db';
import { txtRecordName } from '@/lib/domains';

/** The verification queue: what is waiting on the platform to switch on. */
export const GET = requirePlatformAdmin(async () => {
  const rows = await db.domainVerification.findMany({
    orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
    take: 200,
    include: {
      vendor: {
        select: { id: true, name: true, subdomain: true, status: true },
      },
    },
  });

  return NextResponse.json({
    success: true,
    data: {
      domains: rows.map(row => ({
        id: row.id,
        domain: row.domain,
        status: row.status,
        verifiedAt: row.verifiedAt,
        activatedAt: row.activatedAt,
        lastError: row.lastError,
        lastCheckedAt: row.lastCheckedAt,
        recordName: txtRecordName(row.domain),
        vendor: row.vendor,
      })),
    },
  });
});
