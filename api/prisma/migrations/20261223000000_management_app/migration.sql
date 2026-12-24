-- Management app: sales people, read notifications, points per product and the sign-up bonus.
-- Only adds; nothing already stored is changed.

-- AlterTable
ALTER TABLE "customers" ADD COLUMN     "sales_person_id" UUID;

-- AlterTable
ALTER TABLE "loyalty_rules" ADD COLUMN     "points" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "signup_after" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "signup_pts" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "sales_people" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_people_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "offday_reads" (
    "user_id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "read_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "offday_reads_pkey" PRIMARY KEY ("user_id","booking_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sales_people_name_key" ON "sales_people"("name");

-- CreateIndex
CREATE INDEX "offday_reads_booking_id_idx" ON "offday_reads"("booking_id");

-- CreateIndex
CREATE INDEX "customers_sales_person_id_idx" ON "customers"("sales_person_id");

-- AddForeignKey
ALTER TABLE "customers" ADD CONSTRAINT "customers_sales_person_id_fkey" FOREIGN KEY ("sales_person_id") REFERENCES "sales_people"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offday_reads" ADD CONSTRAINT "offday_reads_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offday_reads" ADD CONSTRAINT "offday_reads_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "offday_bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Rules Prisma cannot express.
ALTER TABLE "loyalty_rules" ADD CONSTRAINT "loyalty_rules_signup_check" CHECK ("signup_pts" >= 0 AND "signup_after" >= 0);
