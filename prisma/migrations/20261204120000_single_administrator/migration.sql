BEGIN;

-- Keep the oldest active administrator when upgrading installations with several accounts.
WITH ranked_admins AS (
    SELECT id, row_number() OVER (ORDER BY active DESC, "createdAt", id) AS position
    FROM "AppUser" WHERE role = 'admin'
), reassigned AS (
    UPDATE "AppUser" AS u SET role = 'production', "updatedAt" = CURRENT_TIMESTAMP
    FROM ranked_admins AS r WHERE u.id = r.id AND r.position > 1
    RETURNING u.id
)
UPDATE "ProfileSession" SET "revokedAt" = CURRENT_TIMESTAMP
WHERE "revokedAt" IS NULL AND "userId" IN (SELECT id FROM reassigned);

UPDATE "AppUser" SET active = true, "updatedAt" = CURRENT_TIMESTAMP
WHERE role = 'admin' AND NOT active;

-- Prisma 6 does not model partial indexes. Keep this constraint in the SQL migration.
CREATE UNIQUE INDEX "AppUser_single_admin_idx" ON "AppUser" (role) WHERE role = 'admin';
ALTER TABLE "AppUser" ADD CONSTRAINT "AppUser_admin_active_check" CHECK (role <> 'admin' OR active);

UPDATE "ProfileAccessConfig" SET enabled = false, "pinHash" = NULL, "updatedAt" = CURRENT_TIMESTAMP
WHERE profile = 'admin' AND EXISTS (SELECT 1 FROM "AppUser" WHERE role = 'admin');

UPDATE "ProfileSession" SET "revokedAt" = CURRENT_TIMESTAMP
WHERE "revokedAt" IS NULL AND "userId" IS NULL
  AND EXISTS (SELECT 1 FROM "AppUser" WHERE role = 'admin');

COMMIT;
