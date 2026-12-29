-- CreateEnum
CREATE TYPE "EnrollmentMode" AS ENUM ('WORK_PROFILE', 'FULLY_MANAGED');

-- AlterTable
ALTER TABLE "devices"
  ADD COLUMN "enrollmentTokenValue" VARCHAR(1024),
  ADD COLUMN "enrollmentMode" "EnrollmentMode";
