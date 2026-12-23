-- The lab's own report (scan, photo or PDF) attached to a lab order as proof.
CREATE TABLE "LabReportFile" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "path" TEXT NOT NULL,
    "uploadedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LabReportFile_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "LabReportFile_orderId_idx" ON "LabReportFile"("orderId");
ALTER TABLE "LabReportFile" ADD CONSTRAINT "LabReportFile_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "LabOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LabReportFile" ADD CONSTRAINT "LabReportFile_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
