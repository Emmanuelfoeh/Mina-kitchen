import { db } from '@/lib/db';

/**
 * Slug generation for menu items and packages.
 *
 * Slugs are stored, not derived at read time. Deriving them meant the detail
 * route had to reverse `slugify` to recover a name — impossible once anything
 * was stripped, so every item with an ampersand or apostrophe 404'd on its own
 * page. A stored slug is also stable across renames, which is what SEO needs.
 */

/** Slug used when a name contains nothing slug-safe (e.g. only symbols). */
const FALLBACK_SLUG = 'item';

/**
 * Convert a display name to a URL-safe slug.
 *
 * Accents are folded to their base letter rather than stripped, so `Àkàrà`
 * becomes `akara` instead of `kr`.
 */
export function slugify(text: string): string {
  const slug = text
    .normalize('NFD') // split accented letters into letter + combining mark
    .replace(/[\u0300-\u036f]/g, '') // drop the combining marks
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '') // remove anything not a word char, space or hyphen
    .replace(/[\s_-]+/g, '-') // collapse whitespace/underscores/hyphens
    .replace(/^-+|-+$/g, ''); // trim leading and trailing hyphens

  return slug || FALLBACK_SLUG;
}

/** Models that carry a vendor-unique slug. */
type SluggedModel = 'menuItem' | 'package';

/**
 * Build a slug that is unique within the vendor, suffixing `-2`, `-3`, … on
 * collision. `excludeId` lets a record keep its own slug when updating.
 *
 * The unique index is still the real guarantee — this only avoids the common
 * case of a predictable collision.
 */
export async function generateUniqueSlug({
  model,
  name,
  vendorId,
  excludeId,
}: {
  model: SluggedModel;
  name: string;
  vendorId: string;
  excludeId?: string;
}): Promise<string> {
  const base = slugify(name);

  // One query: every slug in this vendor that could collide with the base.
  // The two delegates have distinct generic signatures, so branch rather than
  // trying to call a union of them.
  const where = {
    vendorId,
    slug: { startsWith: base },
    ...(excludeId ? { NOT: { id: excludeId } } : {}),
  };
  const taken =
    model === 'menuItem'
      ? await db.menuItem.findMany({ where, select: { slug: true } })
      : await db.package.findMany({ where, select: { slug: true } });

  const used = new Set(
    taken
      .map(row => row.slug)
      .filter((slug): slug is string => typeof slug === 'string')
  );

  if (!used.has(base)) {
    return base;
  }

  let counter = 2;
  while (used.has(`${base}-${counter}`)) {
    counter += 1;
  }
  return `${base}-${counter}`;
}
