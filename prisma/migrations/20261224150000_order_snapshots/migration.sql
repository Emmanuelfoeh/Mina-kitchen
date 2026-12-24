-- AlterTable
ALTER TABLE "order_items" ADD COLUMN     "dishName" TEXT;

-- CreateTable
CREATE TABLE "order_addresses" (
    "orderId" TEXT NOT NULL,
    "street" TEXT NOT NULL,
    "unit" TEXT,
    "city" TEXT NOT NULL,
    "province" TEXT NOT NULL,
    "postalCode" TEXT NOT NULL,

    CONSTRAINT "order_addresses_pkey" PRIMARY KEY ("orderId")
);

-- AddForeignKey
ALTER TABLE "order_addresses" ADD CONSTRAINT "order_addresses_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill existing orders with what their links say today. That is the best
-- record there is: an address edited since the order was placed is copied as
-- edited, and one that was deleted cannot be recovered.
--
-- Both statements only fill gaps, so they are safe to run again by hand for any
-- order the previous release took while this was being deployed.
INSERT INTO "order_addresses" ("orderId", "street", "unit", "city", "province", "postalCode")
SELECT o."id", a."street", a."unit", a."city", a."province", a."postalCode"
FROM "orders" o
JOIN "addresses" a ON a."id" = o."deliveryAddressId"
ON CONFLICT ("orderId") DO NOTHING;

UPDATE "order_items" i
SET "dishName" = m."name"
FROM "menu_items" m
WHERE m."id" = i."menuItemId"
  AND i."dishName" IS NULL;
