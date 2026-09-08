import { NextResponse, type NextRequest } from 'next/server';

import { requirePlatformAdmin } from '@/lib/auth';
import { db } from '@/lib/db';
import { parsePagination, paginationMeta } from '@/lib/query-params';

/**
 * Reading the audit log.
 *
 * It has been written to since Phase 1 and read by nothing, which makes it
 * half a control: a record nobody can look at answers no questions.
 *
 * Read-only by construction — the model has no update or delete path, and the
 * scoped client refuses both.
 */
export const GET = requirePlatformAdmin(async (request: NextRequest) => {
  const { searchParams } = new URL(request.url);
  const pagination = parsePagination(searchParams, 50);

  const vendorId = searchParams.get('vendorId');
  const action = searchParams.get('action');
  const actorId = searchParams.get('actorId');
  const impersonatedOnly = searchParams.get('impersonated') === 'true';

  const where = {
    ...(vendorId ? { vendorId } : {}),
    ...(actorId ? { actorId } : {}),
    // Prefix match, so `vendor.` finds every vendor action without the caller
    // having to know each name.
    ...(action ? { action: { startsWith: action } } : {}),
    ...(impersonatedOnly ? { impersonating: true } : {}),
  };

  const [entries, total] = await Promise.all([
    db.auditLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: pagination.skip,
      take: pagination.limit,
    }),
    db.auditLog.count({ where }),
  ]);

  return NextResponse.json({
    success: true,
    data: {
      entries,
      pagination: paginationMeta(pagination, total),
    },
  });
});
