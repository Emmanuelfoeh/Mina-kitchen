-- Give menu items a stored, tenant-unique slug.
--
-- Slugs used to be derived from the name at read time and reversed at lookup
-- time, which cannot round-trip: anything `slugify` strips (an ampersand, an
-- apostrophe) made the item unreachable on its own detail page.
--
-- This migration is self-contained — add the column, backfill it, then enforce
-- the constraints — so it is safe to run on an existing database without a
-- separate script. The SQL below only ever runs against rows that exist at
-- migration time; every slug written afterwards comes from `slugify` in
-- src/lib/slug.ts.

-- 1. Add the column nullable so existing rows can be filled in.
ALTER TABLE "menu_items" ADD COLUMN "slug" TEXT;

-- 2. Backfill. Mirrors slugify(): lowercase, drop anything that is not a
--    letter/digit/space/underscore/hyphen, collapse separators to a single
--    hyphen, trim hyphens, and fall back to 'item' when nothing is left.
--    Duplicates within a tenant get -2, -3, … in a stable id order.
WITH base AS (
  SELECT
    id,
    "tenantId",
    COALESCE(
      NULLIF(
        trim(BOTH '-' FROM
          regexp_replace(
            regexp_replace(lower("name"), '[^a-z0-9\s_-]', '', 'g'),
            '[\s_-]+', '-', 'g'
          )
        ),
        ''
      ),
      'item'
    ) AS slug
  FROM "menu_items"
),
numbered AS (
  SELECT
    id,
    slug,
    ROW_NUMBER() OVER (PARTITION BY "tenantId", slug ORDER BY id) AS rn
  FROM base
)
UPDATE "menu_items" m
SET "slug" = CASE
  WHEN n.rn = 1 THEN n.slug
  ELSE n.slug || '-' || n.rn::text
END
FROM numbered n
WHERE m.id = n.id;

-- 3. Enforce.
ALTER TABLE "menu_items" ALTER COLUMN "slug" SET NOT NULL;
CREATE UNIQUE INDEX "menu_items_tenantId_slug_key" ON "menu_items"("tenantId", "slug");
