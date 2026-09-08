-- Expand the vendor lifecycle, and add email verification.
--
-- As with the role split, the existing status value is renamed rather than the
-- enum recreated: a TRIAL vendor *is* a trialing vendor, only the name was
-- wrong. Nothing is rewritten and no vendor changes state.

-- 1. The state machine -------------------------------------------------------
ALTER TYPE "VendorStatus" RENAME VALUE 'TRIAL' TO 'TRIALING';

-- Ordered to match the schema so Prisma does not read the type as drifted.
ALTER TYPE "VendorStatus" ADD VALUE 'PENDING_VERIFICATION' BEFORE 'TRIALING';
ALTER TYPE "VendorStatus" ADD VALUE 'PAST_DUE' AFTER 'ACTIVE';
