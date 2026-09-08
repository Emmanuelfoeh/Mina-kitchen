-- Split the vendor role, and add staff invitations.
--
-- The role change is done with RENAME VALUE rather than by recreating the enum
-- and rewriting `users.role`. Renaming preserves every existing row without a
-- data migration: an ADMIN *is* the vendor owner, and a SUPER_ADMIN *is* the
-- platform admin — only the names were wrong. VENDOR_STAFF is genuinely new
-- and starts with no members.

-- 1. Roles -------------------------------------------------------------------
ALTER TYPE "UserRole" RENAME VALUE 'ADMIN' TO 'VENDOR_OWNER';
ALTER TYPE "UserRole" RENAME VALUE 'SUPER_ADMIN' TO 'PLATFORM_ADMIN';

-- Ordered to match the schema, so Prisma does not read the type as drifted.
ALTER TYPE "UserRole" ADD VALUE 'VENDOR_STAFF' BEFORE 'VENDOR_OWNER';

-- 2. Staff invitations -------------------------------------------------------
-- CreateTable
CREATE TABLE "vendor_invitations" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "role" "UserRole" NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "invitedById" TEXT,
    "vendorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vendor_invitations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "vendor_invitations_tokenHash_key" ON "vendor_invitations"("tokenHash");

-- CreateIndex
CREATE INDEX "vendor_invitations_vendorId_createdAt_idx" ON "vendor_invitations"("vendorId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "vendor_invitations_vendorId_email_key" ON "vendor_invitations"("vendorId", "email");

-- AddForeignKey
ALTER TABLE "vendor_invitations" ADD CONSTRAINT "vendor_invitations_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "vendors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

