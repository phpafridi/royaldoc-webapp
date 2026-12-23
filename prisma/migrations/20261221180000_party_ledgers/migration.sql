-- Every journal line can name the supplier, customer, employee or insurer it belongs to,
-- so each of them has a ledger (statement) with a running balance. Old entries are linked
-- automatically by the platform the first time it starts after this update.
CREATE TYPE "PartyType" AS ENUM ('VENDOR', 'CUSTOMER', 'EMPLOYEE', 'INSURER');
ALTER TABLE "JournalLine" ADD COLUMN "partyType" "PartyType";
ALTER TABLE "JournalLine" ADD COLUMN "partyId" TEXT;
CREATE INDEX "JournalLine_partyType_partyId_idx" ON "JournalLine"("partyType", "partyId");
