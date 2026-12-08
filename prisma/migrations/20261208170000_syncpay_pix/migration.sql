ALTER TYPE "PaymentStatus" ADD VALUE 'DISPUTED';

ALTER TABLE "Payment"
  ADD COLUMN "pixCode" TEXT,
  ADD COLUMN "providerRefundId" TEXT;

UPDATE "Payment"
SET "status" = 'FAILED',
    "provider" = 'LEGACY',
    "providerId" = NULL
WHERE "provider" = 'STRIPE' AND "status" = 'PENDING';

UPDATE "Payment"
SET "provider" = 'LEGACY'
WHERE "provider" = 'STRIPE';
