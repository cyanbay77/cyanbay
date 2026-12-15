-- Phase 2: bottles and deposits, off-day bookings, visits, handovers
CREATE SEQUENCE IF NOT EXISTS "offday_ref_seq" START 1;
CREATE SEQUENCE IF NOT EXISTS "handover_ref_seq" START 1;

-- CreateEnum
CREATE TYPE "MoveStatus" AS ENUM ('POSTED', 'PENDING', 'REJECTED');

-- CreateEnum
CREATE TYPE "OffDayStatus" AS ENUM ('BOOKED', 'DELIVERED', 'NOT_DELIVERED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "HandoverStatus" AS ENUM ('OPEN', 'ACCEPTED', 'REJECTED', 'CANCELLED');

-- AlterTable
ALTER TABLE "customers" ADD COLUMN "opening_bottles" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "bottle_moves" (
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "transaction_id" UUID,
    "posting_date" DATE NOT NULL,
    "kind" TEXT NOT NULL,
    "qty" INTEGER NOT NULL,
    "approved_qty" INTEGER,
    "deposit_release" INTEGER,
    "status" "MoveStatus" NOT NULL DEFAULT 'POSTED',
    "note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "decided_by_id" UUID,
    "decided_reason" TEXT,

    CONSTRAINT "bottle_moves_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "offday_bookings" (
    "id" UUID NOT NULL,
    "ref" TEXT NOT NULL DEFAULT ('OFF-'::text || lpad((nextval('offday_ref_seq'::regclass))::text, 5, '0'::text)),
    "customer_id" UUID NOT NULL,
    "for_date" DATE NOT NULL,
    "qty" INTEGER NOT NULL,
    "unit_price" INTEGER NOT NULL,
    "amount" INTEGER NOT NULL,
    "status" "OffDayStatus" NOT NULL DEFAULT 'BOOKED',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelled_at" TIMESTAMPTZ(3),
    "cancelled_by" TEXT,
    "cancel_reason" TEXT,
    "delivery_tx_id" UUID,

    CONSTRAINT "offday_bookings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "visits" (
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "by_id" UUID,
    "date" DATE NOT NULL,
    "code" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "offday_booking_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notified_at" TIMESTAMPTZ(3),

    CONSTRAINT "visits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "handovers" (
    "id" UUID NOT NULL,
    "ref" TEXT NOT NULL DEFAULT ('HO-'::text || lpad((nextval('handover_ref_seq'::regclass))::text, 6, '0'::text)),
    "from_user_id" UUID NOT NULL,
    "to_user_id" UUID NOT NULL,
    "amount" INTEGER NOT NULL,
    "note" TEXT,
    "status" "HandoverStatus" NOT NULL DEFAULT 'OPEN',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "settled_at" TIMESTAMPTZ(3),
    "settled_by_id" UUID,
    "reason" TEXT,
    "transaction_id" UUID,
    "client_id" TEXT,

    CONSTRAINT "handovers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "bottle_moves_customer_id_posting_date_idx" ON "bottle_moves"("customer_id", "posting_date");

-- CreateIndex
CREATE INDEX "bottle_moves_status_idx" ON "bottle_moves"("status");

-- CreateIndex
CREATE UNIQUE INDEX "offday_bookings_ref_key" ON "offday_bookings"("ref");

-- CreateIndex
CREATE INDEX "offday_bookings_for_date_status_idx" ON "offday_bookings"("for_date", "status");

-- CreateIndex
CREATE INDEX "offday_bookings_customer_id_idx" ON "offday_bookings"("customer_id");

-- CreateIndex
CREATE INDEX "visits_date_idx" ON "visits"("date");

-- CreateIndex
CREATE UNIQUE INDEX "handovers_ref_key" ON "handovers"("ref");

-- CreateIndex
CREATE UNIQUE INDEX "handovers_client_id_key" ON "handovers"("client_id");

-- CreateIndex
CREATE INDEX "handovers_status_idx" ON "handovers"("status");

-- CreateIndex
CREATE INDEX "handovers_from_user_id_idx" ON "handovers"("from_user_id");

-- CreateIndex
CREATE INDEX "handovers_to_user_id_idx" ON "handovers"("to_user_id");

-- AddForeignKey
ALTER TABLE "bottle_moves" ADD CONSTRAINT "bottle_moves_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offday_bookings" ADD CONSTRAINT "offday_bookings_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visits" ADD CONSTRAINT "visits_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Rules (not modelled by Prisma)
-- one live off-day booking per customer per day (a trigger, so Prisma's schema stays plain)
CREATE OR REPLACE FUNCTION cb_offday_one_per_day() RETURNS trigger AS $$
BEGIN
  IF NEW.status IN ('BOOKED', 'DELIVERED') AND EXISTS (
    SELECT 1 FROM offday_bookings WHERE customer_id = NEW.customer_id AND for_date = NEW.for_date AND status IN ('BOOKED', 'DELIVERED') AND id <> NEW.id) THEN
    RAISE EXCEPTION 'OFFDAY_EXISTS: an off-day delivery is already booked for this day' USING ERRCODE = 'unique_violation';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER offday_one_per_day BEFORE INSERT OR UPDATE ON "offday_bookings" FOR EACH ROW EXECUTE FUNCTION cb_offday_one_per_day();
ALTER TABLE "handovers" ADD CONSTRAINT "handovers_amount_check" CHECK (amount > 0 AND from_user_id <> to_user_id);
ALTER TABLE "offday_bookings" ADD CONSTRAINT "offday_qty_check" CHECK (qty > 0);
-- bottle moves inherit the day lock of their posting (same rule as entries)
CREATE OR REPLACE FUNCTION cb_guard_bottle_move() RETURNS trigger AS $$
DECLARE r TEXT; d DATE;
BEGIN
  SELECT lock_role, posting_date INTO r, d FROM transactions WHERE id = COALESCE(NEW.transaction_id, OLD.transaction_id);
  IF r IS NOT NULL AND cb_is_closed(r, d) THEN
    RAISE EXCEPTION 'DAY_CLOSED: % is closed for %; reopen it first', d, r USING ERRCODE = 'raise_exception';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER bottle_moves_day_lock BEFORE INSERT OR UPDATE OR DELETE ON "bottle_moves" FOR EACH ROW EXECUTE FUNCTION cb_guard_bottle_move();
