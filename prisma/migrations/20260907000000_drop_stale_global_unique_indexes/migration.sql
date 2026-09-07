-- The initial migration created these as UNIQUE INDEXES (not table constraints).
-- 20260228234731_add_multi_tenant_support tried to remove them with
-- `ALTER TABLE ... DROP CONSTRAINT IF EXISTS`, which is a no-op against an index,
-- so the pre-tenant global uniques survived alongside the new compound ones.
-- That prevents two tenants from sharing a category name, order number, package
-- slug, or customer email. Drop the stale indexes here.

DROP INDEX IF EXISTS "users_email_key";
DROP INDEX IF EXISTS "menu_categories_name_key";
DROP INDEX IF EXISTS "menu_items_categoryId_name_key";
DROP INDEX IF EXISTS "packages_slug_key";
DROP INDEX IF EXISTS "orders_orderNumber_key";
