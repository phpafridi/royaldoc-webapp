-- AlterTable
ALTER TABLE "User" ADD COLUMN     "avatarAt" TIMESTAMP(3),
ADD COLUMN     "avatarPath" TEXT,
ADD COLUMN     "chatPausedNote" TEXT,
ADD COLUMN     "chatPausedUntil" TIMESTAMP(3),
ADD COLUMN     "profileCompletedAt" TIMESTAMP(3),
ADD COLUMN     "tokenVersion" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Patient" ADD COLUMN     "emergencyName" TEXT,
ADD COLUMN     "emergencyPhone" TEXT;

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "dueMethod" "PaymentMethod";

-- CreateTable
CREATE TABLE "LoginAttempt" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "ip" TEXT,
    "success" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoginAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LoginAttempt_key_createdAt_idx" ON "LoginAttempt"("key", "createdAt");

-- CreateIndex
CREATE INDEX "LoginAttempt_ip_createdAt_idx" ON "LoginAttempt"("ip", "createdAt");

-- Accounts that existed before first-time profile setup was added count as complete.
UPDATE "User" SET "profileCompletedAt" = CURRENT_TIMESTAMP WHERE "profileCompletedAt" IS NULL;
