-- Branch flows: bottle and cap sales from stock, customer discounts at the counter, stock and
-- JazzCash/bank handovers, and the branch rep's location.

-- AlterEnum
ALTER TYPE "ProductKind" ADD VALUE 'GOODS';

-- AlterTable
ALTER TABLE "customers" ALTER COLUMN "overpay_limit" SET DEFAULT 5000;

-- AlterTable
ALTER TABLE "handovers" ADD COLUMN     "from_holder" TEXT,
ADD COLUMN     "items" JSONB,
ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'CASH',
ADD COLUMN     "tid" TEXT,
ADD COLUMN     "to_account" TEXT,
ADD COLUMN     "to_holder" TEXT,
ALTER COLUMN "to_user_id" DROP NOT NULL;

-- CreateTable
CREATE TABLE "customer_discounts" (
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "product_id" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "effective_from" DATE NOT NULL,
    "set_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_discounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_moves" (
    "id" UUID NOT NULL,
    "transaction_id" UUID NOT NULL,
    "holder" TEXT NOT NULL,
    "product_id" TEXT NOT NULL,
    "qty" INTEGER NOT NULL,
    "posting_date" DATE NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_moves_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_locations" (
    "user_id" UUID NOT NULL,
    "status" TEXT NOT NULL,
    "lat" DECIMAL(9,6),
    "lng" DECIMAL(9,6),
    "accuracy" INTEGER,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "staff_locations_pkey" PRIMARY KEY ("user_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "customer_discounts_customer_id_product_id_effective_from_key" ON "customer_discounts"("customer_id", "product_id", "effective_from");

-- CreateIndex
CREATE INDEX "stock_moves_holder_product_id_idx" ON "stock_moves"("holder", "product_id");

-- CreateIndex
CREATE INDEX "stock_moves_transaction_id_idx" ON "stock_moves"("transaction_id");

-- AddForeignKey
ALTER TABLE "customer_discounts" ADD CONSTRAINT "customer_discounts_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_discounts" ADD CONSTRAINT "customer_discounts_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_moves" ADD CONSTRAINT "stock_moves_transaction_id_fkey" FOREIGN KEY ("transaction_id") REFERENCES "transactions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_moves" ADD CONSTRAINT "stock_moves_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_locations" ADD CONSTRAINT "staff_locations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Rules Prisma cannot express.
-- (The old rule "amount above 0" becomes part of the check below: stock handovers carry no amount.)
ALTER TABLE "handovers" DROP CONSTRAINT IF EXISTS "handovers_amount_check";
-- A handover is either cash to one person or one account (with its transaction ID), or stock from one holder to another.
ALTER TABLE "handovers" ADD CONSTRAINT "handovers_shape_check" CHECK (
  ("kind" = 'CASH' AND "amount" > 0 AND "items" IS NULL AND "from_holder" IS NULL AND "to_holder" IS NULL
    AND (("to_user_id" IS NOT NULL AND "to_user_id" <> "from_user_id" AND "to_account" IS NULL) OR ("to_user_id" IS NULL AND "to_account" IN ('jazz', 'bank') AND "tid" IS NOT NULL)))
  OR ("kind" = 'STOCK' AND "amount" = 0 AND "items" IS NOT NULL AND "to_user_id" IS NULL AND "to_account" IS NULL
    AND "from_holder" IS NOT NULL AND "to_holder" IS NOT NULL AND "from_holder" <> "to_holder"));
ALTER TABLE "stock_moves" ADD CONSTRAINT "stock_moves_qty_check" CHECK ("qty" <> 0);
ALTER TABLE "customer_discounts" ADD CONSTRAINT "customer_discounts_amount_check" CHECK ("amount" >= 0);

-- Stock entries carry the posting date of their transaction and are locked with its day, like money lines.
CREATE OR REPLACE FUNCTION cb_stock_posting_date() RETURNS trigger AS $$
BEGIN
  SELECT posting_date INTO NEW.posting_date FROM transactions WHERE id = NEW.transaction_id;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER stock_moves_posting_date
  BEFORE INSERT OR UPDATE ON "stock_moves"
  FOR EACH ROW EXECUTE FUNCTION cb_stock_posting_date();

CREATE TRIGGER stock_moves_day_lock
  BEFORE INSERT OR UPDATE OR DELETE ON "stock_moves"
  FOR EACH ROW EXECUTE FUNCTION cb_guard_line();
