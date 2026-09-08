-- Backfill vendors that existed before onboarding did.
--
-- `publishedAt` gates the storefront: null means closed, whatever the status
-- says. That is the right default for a store being built, and exactly the
-- wrong one for a store that has been serving customers for months — without
-- this, deploying the previous migration would take every existing storefront
-- offline.
--
-- A vendor that predates this column was, by definition, already reachable, so
-- it is published as of its creation date. PENDING_VERIFICATION is excluded on
-- principle, though nothing can be in that state yet.
UPDATE "vendors"
SET "publishedAt" = "createdAt"
WHERE "publishedAt" IS NULL
  AND "status" <> 'PENDING_VERIFICATION';

-- Adopt the existing owner where there is exactly one, so `ownerId` is not
-- null for stores that plainly have an owner. Ambiguous cases are left null
-- rather than guessed.
UPDATE "vendors" v
SET "ownerId" = (
  SELECT u."id" FROM "users" u
  WHERE u."vendorId" = v."id" AND u."role" = 'VENDOR_OWNER'
  LIMIT 1
)
WHERE v."ownerId" IS NULL
  AND (
    SELECT count(*) FROM "users" u
    WHERE u."vendorId" = v."id" AND u."role" = 'VENDOR_OWNER'
  ) = 1;

-- Anyone already using the product has proved their address in practice; the
-- alternative is locking out every existing account on the next deploy.
UPDATE "users"
SET "emailVerifiedAt" = "createdAt"
WHERE "emailVerifiedAt" IS NULL;
