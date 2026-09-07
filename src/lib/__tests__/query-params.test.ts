/**
 * @jest-environment node
 */
import {
  parsePagination,
  parseSort,
  paginationMeta,
  safeJsonParse,
  MAX_PAGE_SIZE,
} from '../query-params';

const params = (qs: string) => new URLSearchParams(qs);

describe('parsePagination', () => {
  it('uses defaults when nothing is supplied', () => {
    expect(parsePagination(params(''))).toEqual({
      page: 1,
      limit: 20,
      skip: 0,
    });
  });

  it('honours a supplied default limit', () => {
    expect(parsePagination(params(''), 50).limit).toBe(50);
  });

  it('reads valid values', () => {
    expect(parsePagination(params('page=3&limit=25'))).toEqual({
      page: 3,
      limit: 25,
      skip: 50,
    });
  });

  it('caps limit at the maximum', () => {
    // `?limit=999999` used to dump the whole table with every relation.
    expect(parsePagination(params('limit=999999')).limit).toBe(MAX_PAGE_SIZE);
  });

  it.each([
    ['limit=abc', 'non-numeric'],
    ['limit=', 'empty'],
    ['limit=0', 'zero'],
    ['limit=-5', 'negative'],
    ['limit=NaN', 'literal NaN'],
    ['limit=1e999', 'infinite'],
  ])('falls back for %s (%s) instead of producing NaN', qs => {
    // `take: NaN` is a Prisma validation error, i.e. a 500 from a query string.
    const { limit, skip } = parsePagination(params(qs));
    expect(Number.isInteger(limit)).toBe(true);
    expect(limit).toBeGreaterThan(0);
    expect(Number.isInteger(skip)).toBe(true);
  });

  it.each(['page=abc', 'page=0', 'page=-2', 'page='])(
    'falls back for %s',
    qs => {
      expect(parsePagination(params(qs)).page).toBe(1);
    }
  );

  it('always yields a non-negative skip', () => {
    for (const qs of ['page=-99', 'page=0', 'page=abc', 'page=1']) {
      expect(parsePagination(params(qs)).skip).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('parseSort', () => {
  const allowed = ['createdAt', 'name', 'total'] as const;

  it('accepts an allowed field', () => {
    expect(parseSort(params('sortBy=name'), allowed, 'createdAt')).toEqual({
      field: 'name',
      order: 'desc',
    });
  });

  it('falls back for a field not on the allowlist', () => {
    // An unknown column reached Prisma as an unknown field and 500'd the page.
    expect(
      parseSort(params('sortBy=passwordHash'), allowed, 'createdAt').field
    ).toBe('createdAt');
  });

  it.each(['sortBy=', 'sortBy=__proto__', 'sortBy=id;DROP TABLE users'])(
    'falls back for %s',
    qs => {
      expect(parseSort(params(qs), allowed, 'createdAt').field).toBe(
        'createdAt'
      );
    }
  );

  it('reads asc and defaults everything else to desc', () => {
    expect(parseSort(params('sortOrder=asc'), allowed, 'createdAt').order).toBe(
      'asc'
    );
    expect(
      parseSort(params('sortOrder=DESC'), allowed, 'createdAt').order
    ).toBe('desc');
    expect(
      parseSort(params('sortOrder=sideways'), allowed, 'createdAt').order
    ).toBe('desc');
  });

  it('honours an explicit default order', () => {
    expect(parseSort(params(''), allowed, 'name', 'asc').order).toBe('asc');
  });
});

describe('paginationMeta', () => {
  it('describes a middle page', () => {
    expect(paginationMeta({ page: 2, limit: 10, skip: 10 }, 35)).toEqual({
      page: 2,
      limit: 10,
      totalCount: 35,
      totalPages: 4,
      hasNext: true,
      hasPrev: true,
    });
  });

  it('handles an empty result set without claiming a next page', () => {
    expect(paginationMeta({ page: 1, limit: 20, skip: 0 }, 0)).toMatchObject({
      totalPages: 0,
      hasNext: false,
      hasPrev: false,
    });
  });

  it('marks the last page as having no next', () => {
    expect(paginationMeta({ page: 4, limit: 10, skip: 30 }, 35)).toMatchObject({
      hasNext: false,
      hasPrev: true,
    });
  });
});

describe('safeJsonParse', () => {
  it('parses valid JSON', () => {
    expect(safeJsonParse('{"a":1}', {})).toEqual({ a: 1 });
  });

  it.each([
    ['not json', 'garbage'],
    ['', 'empty string'],
    ['{unclosed', 'truncated'],
  ])('falls back for %p (%s)', raw => {
    // One malformed row must not 500 an entire listing.
    expect(safeJsonParse(raw, { fallback: true })).toEqual({ fallback: true });
  });

  it('falls back for null and undefined', () => {
    expect(safeJsonParse(null, {})).toEqual({});
    expect(safeJsonParse(undefined, {})).toEqual({});
  });
});
