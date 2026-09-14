-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "currency" TEXT NOT NULL DEFAULT 'CAD';

-- Backfill from the vendor each order belongs to. The column default is only
-- correct for a platform where every vendor is CAD, which is true today and
-- is exactly the assumption that stops being true the moment someone uses the
-- new currency field. Existing orders were priced in their vendor's currency,
-- so that is what they record.
UPDATE "orders" o
SET "currency" = v."currency"
FROM "vendors" v
WHERE o."vendorId" = v."id";
