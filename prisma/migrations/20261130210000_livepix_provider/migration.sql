ALTER TABLE "Payment" ADD COLUMN "provider" TEXT;

UPDATE "Payment"
SET "provider" = 'LEGACY'
WHERE "providerId" IS NOT NULL;
