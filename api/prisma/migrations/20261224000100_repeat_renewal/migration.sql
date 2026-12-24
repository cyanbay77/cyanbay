-- When a refresh token was first used, so a phone that lost the reply can repeat the renewal for a short time.
-- Only adds; tokens already used stay refused.

-- AlterTable
ALTER TABLE "refresh_tokens" ADD COLUMN     "used_at" TIMESTAMPTZ(3);
