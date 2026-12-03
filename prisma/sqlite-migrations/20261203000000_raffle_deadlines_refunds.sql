ALTER TABLE "Raffle" ADD COLUMN "endsAt" DATETIME;
ALTER TABLE "Entry" ADD COLUMN "expiresAt" DATETIME;
ALTER TABLE "Payment" ADD COLUMN "expiredAt" DATETIME;
ALTER TABLE "Payment" ADD COLUMN "raffleId" TEXT;

UPDATE "Entry"
SET "expiresAt" = MIN(
  datetime("createdAt", '+3 days'),
  COALESCE((SELECT "endsAt" FROM "Raffle" WHERE "Raffle"."id" = "Entry"."raffleId"), datetime("createdAt", '+3 days'))
)
WHERE "status" = 'PENDING';

UPDATE "Payment"
SET "raffleId" = (
  SELECT MIN("raffleId") FROM "Entry" WHERE "Entry"."paymentId" = "Payment"."id"
);
