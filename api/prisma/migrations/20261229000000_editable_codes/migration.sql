-- Editable product codes, store item codes and counters for automatically generated codes.
-- Product ids stay as they are: prices, sales and the mobile apps refer to them.

-- AlterTable
ALTER TABLE "products" ADD COLUMN "code" TEXT;
UPDATE "products" SET "code" = "id";
UPDATE "products" SET "code" = '19L' WHERE "id" = 'R19' AND NOT EXISTS (SELECT 1 FROM "products" WHERE "id" = '19L');
UPDATE "products" SET "code" = '13L' WHERE "id" = 'R13' AND NOT EXISTS (SELECT 1 FROM "products" WHERE "id" = '13L');
ALTER TABLE "products" ALTER COLUMN "code" SET NOT NULL;
CREATE UNIQUE INDEX "products_code_key" ON "products"("code");

-- CreateTable
CREATE TABLE "code_counters" (
    "key" TEXT NOT NULL,
    "last" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "code_counters_pkey" PRIMARY KEY ("key")
);

-- AlterTable
ALTER TABLE "store_items" ADD COLUMN "code" TEXT;
UPDATE "store_items" s SET "code" = 'SI' || lpad(n.n::text, GREATEST(3, length(n.n::text)), '0')
  FROM (SELECT "id", row_number() OVER (ORDER BY "created_at", "id") AS n FROM "store_items") n WHERE n."id" = s."id";
ALTER TABLE "store_items" ALTER COLUMN "code" SET NOT NULL;
CREATE UNIQUE INDEX "store_items_code_key" ON "store_items"("code");
INSERT INTO "code_counters" ("key", "last") SELECT 'store', COUNT(*) FROM "store_items";
