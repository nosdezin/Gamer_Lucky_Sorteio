CREATE TABLE "PasswordResetChallenge" (
  "id" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "codeHash" TEXT NOT NULL,
  "requestIpHash" TEXT NOT NULL,
  "attemptCount" INTEGER NOT NULL DEFAULT 0,
  "expiresAt" TIMESTAMPTZ NOT NULL,
  "consumedAt" TIMESTAMPTZ,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PasswordResetChallenge_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PasswordResetChallenge_email_createdAt_idx" ON "PasswordResetChallenge"("email", "createdAt");
CREATE INDEX "PasswordResetChallenge_requestIpHash_createdAt_idx" ON "PasswordResetChallenge"("requestIpHash", "createdAt");

ALTER TABLE "Entry" ADD COLUMN "paymentId" TEXT;
ALTER TABLE "Entry"
  ADD CONSTRAINT "Entry_paymentId_fkey"
  FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE SET NULL;
CREATE INDEX "Entry_paymentId_idx" ON "Entry"("paymentId");
ALTER TABLE "Payment" ALTER COLUMN "entryId" DROP NOT NULL;

ALTER TABLE "PasswordResetChallenge" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_public_password_reset_challenge" ON "PasswordResetChallenge"
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
