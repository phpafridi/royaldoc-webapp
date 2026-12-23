-- Prescriptions: medicine given from our stock during the visit
ALTER TABLE "PrescriptionItem" ADD COLUMN "productId" TEXT, ADD COLUMN "dispensedQty" INTEGER;
ALTER TABLE "PrescriptionItem" ADD CONSTRAINT "PrescriptionItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CRM: ad source details, Meta lead id, form answers; activity outcome and follow-up date
ALTER TABLE "Lead" ADD COLUMN "campaign" TEXT, ADD COLUMN "adName" TEXT, ADD COLUMN "formName" TEXT, ADD COLUMN "metaLeadId" TEXT, ADD COLUMN "answers" JSONB;
CREATE UNIQUE INDEX "Lead_metaLeadId_key" ON "Lead"("metaLeadId");
ALTER TABLE "LeadActivity" ADD COLUMN "outcome" TEXT, ADD COLUMN "nextAt" TIMESTAMP(3);

-- Customers: every existing app sign-up becomes a customer (a person) linked to the account
INSERT INTO "Customer" ("id", "kind", "name", "phone", "email", "userId", "notes", "active", "createdAt")
SELECT 'cusapp_' || u."id", 'PERSON', u."name", u."phone", u."email", u."id", 'Signed up in the app', true, u."createdAt"
FROM "User" u
WHERE u."role" = 'PATIENT' AND NOT EXISTS (SELECT 1 FROM "Customer" c WHERE c."userId" = u."id");
