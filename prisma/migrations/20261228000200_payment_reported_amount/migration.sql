-- Additive: amount the gateway reported on an amount-mismatch row, so an admin credit never exceeds it.
ALTER TABLE "Payment" ADD COLUMN "reportedAmount" INTEGER;
