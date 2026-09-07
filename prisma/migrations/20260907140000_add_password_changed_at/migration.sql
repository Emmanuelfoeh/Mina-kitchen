-- Track when a user's password last changed, so tokens minted before that
-- instant can be rejected.
--
-- Deliberately nullable with no backfill: setting it to now() would invalidate
-- every session on deploy. NULL means "never changed since this column
-- existed", and getAuthUser treats that as no restriction.
ALTER TABLE "users" ADD COLUMN "passwordChangedAt" TIMESTAMP(3);
