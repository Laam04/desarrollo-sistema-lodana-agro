CREATE TABLE "AppUser" (
    "id" TEXT NOT NULL,
    "username" TEXT NOT NULL CHECK ("username" ~ '^[a-z0-9][a-z0-9._-]{2,31}$'),
    "fullName" TEXT NOT NULL,
    "jobTitle" TEXT NOT NULL,
    "role" TEXT NOT NULL CHECK ("role" IN ('production', 'queries', 'admin')),
    "pinHash" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "lastLoginAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "AppUser_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AppUser_username_key" ON "AppUser"("username");
CREATE INDEX "AppUser_role_active_idx" ON "AppUser"("role", "active");
ALTER TABLE "ProfileSession" ADD COLUMN "userId" TEXT;
ALTER TABLE "ProfileSession" ADD CONSTRAINT "ProfileSession_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "AppUser"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "ProfileSession_userId_revokedAt_idx" ON "ProfileSession"("userId", "revokedAt");

UPDATE "ProfileSession" SET "revokedAt" = CURRENT_TIMESTAMP WHERE "revokedAt" IS NULL;
DELETE FROM "ProfileLoginAttempt" WHERE "profile" IN ('production', 'queries', 'reception');
