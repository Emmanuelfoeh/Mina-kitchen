-- Rename Tenant -> Vendor, and add the append-only audit log.
--
-- Every statement here is a RENAME. No table, column or index is dropped and
-- recreated, so this migration preserves all data and does not rewrite any
-- table. Constraint and index names are renamed explicitly as well: Prisma
-- derives their names from the model and field names, so leaving them as
-- `*_tenantId_*` would read as permanent drift on every later `migrate dev`.

-- 1. Enums ------------------------------------------------------------------
ALTER TYPE "TenantPlan" RENAME TO "VendorPlan";
ALTER TYPE "TenantStatus" RENAME TO "VendorStatus";

-- 2. The tenants table itself ----------------------------------------------
ALTER TABLE "tenants" RENAME TO "vendors";
ALTER TABLE "vendors" RENAME CONSTRAINT "tenants_pkey" TO "vendors_pkey";
ALTER INDEX "tenants_subdomain_key" RENAME TO "vendors_subdomain_key";
ALTER INDEX "tenants_customDomain_key" RENAME TO "vendors_customDomain_key";

-- 3. The tenantId foreign key columns --------------------------------------
ALTER TABLE "users" RENAME COLUMN "tenantId" TO "vendorId";
ALTER TABLE "menu_categories" RENAME COLUMN "tenantId" TO "vendorId";
ALTER TABLE "menu_items" RENAME COLUMN "tenantId" TO "vendorId";
ALTER TABLE "packages" RENAME COLUMN "tenantId" TO "vendorId";
ALTER TABLE "orders" RENAME COLUMN "tenantId" TO "vendorId";
ALTER TABLE "carts" RENAME COLUMN "tenantId" TO "vendorId";
ALTER TABLE "subscriptions" RENAME COLUMN "tenantId" TO "vendorId";
ALTER TABLE "inquiries" RENAME COLUMN "tenantId" TO "vendorId";

-- 4. Foreign key constraints ------------------------------------------------
ALTER TABLE "users" RENAME CONSTRAINT "users_tenantId_fkey" TO "users_vendorId_fkey";
ALTER TABLE "menu_categories" RENAME CONSTRAINT "menu_categories_tenantId_fkey" TO "menu_categories_vendorId_fkey";
ALTER TABLE "menu_items" RENAME CONSTRAINT "menu_items_tenantId_fkey" TO "menu_items_vendorId_fkey";
ALTER TABLE "packages" RENAME CONSTRAINT "packages_tenantId_fkey" TO "packages_vendorId_fkey";
ALTER TABLE "orders" RENAME CONSTRAINT "orders_tenantId_fkey" TO "orders_vendorId_fkey";
ALTER TABLE "carts" RENAME CONSTRAINT "carts_tenantId_fkey" TO "carts_vendorId_fkey";
ALTER TABLE "subscriptions" RENAME CONSTRAINT "subscriptions_tenantId_fkey" TO "subscriptions_vendorId_fkey";
ALTER TABLE "inquiries" RENAME CONSTRAINT "inquiries_tenantId_fkey" TO "inquiries_vendorId_fkey";

-- 5. Unique constraints and indexes ----------------------------------------
ALTER INDEX "users_tenantId_email_key" RENAME TO "users_vendorId_email_key";
ALTER INDEX "users_tenantId_createdAt_idx" RENAME TO "users_vendorId_createdAt_idx";
ALTER INDEX "menu_categories_tenantId_name_key" RENAME TO "menu_categories_vendorId_name_key";
ALTER INDEX "menu_items_tenantId_categoryId_name_key" RENAME TO "menu_items_vendorId_categoryId_name_key";
ALTER INDEX "menu_items_tenantId_slug_key" RENAME TO "menu_items_vendorId_slug_key";
ALTER INDEX "menu_items_tenantId_createdAt_idx" RENAME TO "menu_items_vendorId_createdAt_idx";
ALTER INDEX "packages_tenantId_slug_key" RENAME TO "packages_vendorId_slug_key";
ALTER INDEX "packages_tenantId_createdAt_idx" RENAME TO "packages_vendorId_createdAt_idx";
ALTER INDEX "orders_tenantId_orderNumber_key" RENAME TO "orders_vendorId_orderNumber_key";
ALTER INDEX "orders_tenantId_createdAt_idx" RENAME TO "orders_vendorId_createdAt_idx";
ALTER INDEX "subscriptions_tenantId_userId_idx" RENAME TO "subscriptions_vendorId_userId_idx";
ALTER INDEX "inquiries_tenantId_createdAt_idx" RENAME TO "inquiries_vendorId_createdAt_idx";

-- 6. The append-only audit log --------------------------------------------
-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "actorId" TEXT,
    "actorEmail" TEXT,
    "actorRole" "UserRole",
    "impersonating" BOOLEAN NOT NULL DEFAULT false,
    "action" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "targetLabel" TEXT,
    "before" JSONB,
    "after" JSONB,
    "ip" TEXT,
    "userAgent" TEXT,
    "vendorId" TEXT,
    "vendorSubdomain" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "audit_logs_vendorId_createdAt_idx" ON "audit_logs"("vendorId", "createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_actorId_createdAt_idx" ON "audit_logs"("actorId", "createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_action_createdAt_idx" ON "audit_logs"("action", "createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_createdAt_idx" ON "audit_logs"("createdAt");

