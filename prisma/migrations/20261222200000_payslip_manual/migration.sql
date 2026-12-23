-- Hand-entered payslip values (absent days, deductions, overtime) kept across recalculation
ALTER TABLE "Payslip" ADD COLUMN "manual" JSONB;
