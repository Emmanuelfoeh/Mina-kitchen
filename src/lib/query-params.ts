/**
 * Query-string parsing for list endpoints.
 *
 * Every admin list route did `parseInt(searchParams.get('limit') || '20')` with
 * no bounds. `?limit=999999` dumped the whole table with all its relations,
 * and `?limit=abc` produced `take: NaN`, which Prisma rejects as a 500. Sort
 * fields went straight into `orderBy: { [sortBy]: sortOrder }`, so any unknown
 * column was a one-request way to break the page for whoever tried it.
 */

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

export interface Pagination {
  page: number;
  limit: number;
  skip: number;
}

/** Parse a positive integer, falling back when absent, NaN or out of range. */
function positiveInt(
  raw: string | null,
  fallback: number,
  max: number
): number {
  const parsed = Number.parseInt(raw ?? '', 10);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.min(parsed, max);
}

/**
 * Clamped page/limit, safe to hand straight to Prisma.
 *
 * `page` is bounded generously — a large offset is a slow query but not an
 * unbounded response — while `limit` is capped hard at MAX_PAGE_SIZE.
 */
export function parsePagination(
  searchParams: URLSearchParams,
  defaultLimit: number = DEFAULT_PAGE_SIZE
): Pagination {
  const page = positiveInt(searchParams.get('page'), 1, 1_000_000);
  const limit = positiveInt(
    searchParams.get('limit'),
    defaultLimit,
    MAX_PAGE_SIZE
  );

  return { page, limit, skip: (page - 1) * limit };
}

export type SortOrder = 'asc' | 'desc';

export interface Sort<TField extends string> {
  field: TField;
  order: SortOrder;
}

/**
 * Validate `sortBy`/`sortOrder` against an allowlist of columns.
 *
 * Prisma parameterises values, so an arbitrary field name is not SQL injection
 * — but it is an unhandled validation error, which surfaces as a 500.
 */
export function parseSort<TField extends string>(
  searchParams: URLSearchParams,
  allowed: readonly TField[],
  defaultField: TField,
  defaultOrder: SortOrder = 'desc'
): Sort<TField> {
  const requestedField = searchParams.get('sortBy');
  const field = allowed.includes(requestedField as TField)
    ? (requestedField as TField)
    : defaultField;

  const requestedOrder = searchParams.get('sortOrder');
  const order: SortOrder = requestedOrder === 'asc' ? 'asc' : defaultOrder;

  return { field, order };
}

/** Standard pagination envelope returned by the list endpoints. */
export function paginationMeta(
  { page, limit }: Pagination,
  totalCount: number
) {
  const totalPages = Math.ceil(totalCount / limit) || 0;
  return {
    page,
    limit,
    totalCount,
    totalPages,
    hasNext: page < totalPages,
    hasPrev: page > 1,
  };
}

/**
 * Parse a JSON column defensively.
 *
 * One malformed row must not take a whole listing offline — `JSON.parse` on
 * `vendor.settings` inside a `.map()` threw and 500'd the entire super-admin
 * page rather than degrading a single card.
 */
export function safeJsonParse<T>(
  value: string | null | undefined,
  fallback: T
): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}
