ALTER TYPE "RaffleStatus" ADD VALUE IF NOT EXISTS 'CANCELLED';
ALTER TYPE "PaymentStatus" ADD VALUE IF NOT EXISTS 'REFUND_PENDING';
ALTER TYPE "PaymentStatus" ADD VALUE IF NOT EXISTS 'REFUNDED';

ALTER TABLE "Raffle" ADD COLUMN "endsAt" TIMESTAMPTZ;
ALTER TABLE "Entry" ADD COLUMN "expiresAt" TIMESTAMPTZ;
ALTER TABLE "Payment" ADD COLUMN "expiredAt" TIMESTAMPTZ;
ALTER TABLE "Payment" ADD COLUMN "raffleId" TEXT;

UPDATE "Entry" AS entry
SET "expiresAt" = LEAST(entry."createdAt" + INTERVAL '3 days', COALESCE(raffle."endsAt", entry."createdAt" + INTERVAL '3 days'))
FROM "Raffle" AS raffle
WHERE raffle."id" = entry."raffleId" AND entry."status" = 'PENDING';

UPDATE "Payment" AS payment
SET "raffleId" = (
  SELECT MIN(entry."raffleId")
  FROM "Entry" AS entry
  WHERE entry."paymentId" = payment."id"
);
