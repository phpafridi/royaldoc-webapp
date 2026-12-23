-- Salary advances: given once, recovered from payroll in monthly instalments.
CREATE TABLE "SalaryAdvance" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "monthly" DECIMAL(12,2) NOT NULL,
    "startMonth" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "reference" TEXT,
    "reason" TEXT,
    "byId" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SalaryAdvance_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SalaryAdvance_number_key" ON "SalaryAdvance"("number");
CREATE INDEX "SalaryAdvance_employeeId_idx" ON "SalaryAdvance"("employeeId");
ALTER TABLE "SalaryAdvance" ADD CONSTRAINT "SalaryAdvance_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Payslip" ADD COLUMN "advanceDeduction" DECIMAL(12,2) NOT NULL DEFAULT 0;
ALTER TABLE "Payslip" ADD COLUMN "advanceEdited" BOOLEAN NOT NULL DEFAULT false;
