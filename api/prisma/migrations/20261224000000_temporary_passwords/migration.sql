-- Temporary customer passwords given by the owner (sign-in without SMS).
-- Only adds; nothing already stored is changed.

-- AlterTable
ALTER TABLE "customers" ADD COLUMN     "temp_password_until" TIMESTAMPTZ(3);
