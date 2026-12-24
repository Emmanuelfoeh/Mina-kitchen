-- AlterTable
ALTER TABLE "users" ADD COLUMN     "disabledAt" TIMESTAMP(3);

-- Carry over the accounts somebody switched off.
--
-- "isVerified" was the old switch, and false is also what everyone who
-- registered for themselves has, so it cannot say who was disabled on purpose.
-- The audit log can: it names each account and what it was set to, one at a
-- time or, for a bulk change, as a list. An account switched back on since has
-- "isVerified" true and is left alone.
UPDATE "users" u
SET "disabledAt" = off."at"
FROM (
  SELECT t."userId", MAX(t."createdAt") AS "at"
  FROM (
    SELECT "targetId" AS "userId", "createdAt"
    FROM "audit_logs"
    WHERE "targetType" = 'User' AND "after"->>'isVerified' = 'false'
    UNION ALL
    SELECT jsonb_array_elements_text("after"->'userIds'), "createdAt"
    FROM "audit_logs"
    WHERE "targetType" = 'User' AND "after"->>'isVerified' = 'false'
      AND jsonb_typeof("after"->'userIds') = 'array'
  ) t
  GROUP BY t."userId"
) off
WHERE u."id" = off."userId"
  AND u."isVerified" = false
  AND u."role" <> 'PLATFORM_ADMIN';
