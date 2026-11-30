ALTER TABLE "Payment" ADD COLUMN "userId" TEXT;

UPDATE "Payment" AS payment
SET "userId" = (
  SELECT entry."userId"
  FROM "Entry" AS entry
  WHERE entry."paymentId" = payment."id"
  ORDER BY entry."createdAt"
  LIMIT 1
)
WHERE payment."userId" IS NULL;

UPDATE "Payment" AS payment
SET "userId" = (
  SELECT entry."userId"
  FROM "Entry" AS entry
  WHERE entry."id" = payment."entryId"
)
WHERE payment."userId" IS NULL AND payment."entryId" IS NOT NULL;

ALTER TABLE "Payment"
  ADD CONSTRAINT "Payment_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "Payment_userId_idx" ON "Payment"("userId");
