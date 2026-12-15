-- Phase 5: reports (meter readings, owner settings, points-expiry alert flag)

-- AlterTable
ALTER TABLE "points_entries" ADD COLUMN     "expiry_notified_at" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "meter_readings" (
    "id" UUID NOT NULL,
    "branch_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "reading" INTEGER NOT NULL,
    "note" TEXT,
    "by_id" UUID,
    "by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "meter_readings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app_settings" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" UUID,

    CONSTRAINT "app_settings_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "meter_readings_branch_id_date_key" ON "meter_readings"("branch_id", "date");

-- AddForeignKey
ALTER TABLE "meter_readings" ADD CONSTRAINT "meter_readings_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
