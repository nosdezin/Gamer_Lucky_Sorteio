CREATE TYPE "UserRole" AS ENUM ('USER', 'ADMIN');
CREATE TYPE "RaffleStatus" AS ENUM ('OPEN', 'DRAWN');
CREATE TYPE "EntryStatus" AS ENUM ('PENDING', 'PAID');
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'PAID', 'FAILED');

CREATE TABLE "User" (
  "id" TEXT PRIMARY KEY,
  "name" TEXT NOT NULL,
  "email" TEXT NOT NULL UNIQUE,
  "passwordHash" TEXT NOT NULL,
  "role" "UserRole" NOT NULL DEFAULT 'USER',
  "instagramHandle" TEXT,
  "xHandle" TEXT,
  "profileCompleted" BOOLEAN NOT NULL DEFAULT FALSE,
  "avatarUrl" TEXT,
  "avatarImageId" TEXT UNIQUE,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "ImageAsset" (
  "id" TEXT PRIMARY KEY,
  "storagePath" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "Raffle" (
  "id" TEXT PRIMARY KEY,
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "prize" TEXT NOT NULL,
  "platform" TEXT NOT NULL DEFAULT 'STEAM',
  "imageUrl" TEXT,
  "imageAssetId" TEXT UNIQUE,
  "priceCents" INTEGER NOT NULL DEFAULT 0,
  "entryLimit" INTEGER NOT NULL,
  "status" "RaffleStatus" NOT NULL DEFAULT 'OPEN',
  "winnerNumber" INTEGER,
  "winnerUserId" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "drawnAt" TIMESTAMPTZ,
  CONSTRAINT "Raffle_imageAssetId_fkey" FOREIGN KEY ("imageAssetId") REFERENCES "ImageAsset"("id") ON DELETE SET NULL
);

CREATE TABLE "Entry" (
  "id" TEXT PRIMARY KEY,
  "raffleId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "number" INTEGER NOT NULL,
  "status" "EntryStatus" NOT NULL DEFAULT 'PENDING',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Entry_raffleId_fkey" FOREIGN KEY ("raffleId") REFERENCES "Raffle"("id") ON DELETE CASCADE,
  CONSTRAINT "Entry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE,
  UNIQUE ("raffleId", "number")
);

CREATE TABLE "Payment" (
  "id" TEXT PRIMARY KEY,
  "entryId" TEXT NOT NULL UNIQUE,
  "amountCents" INTEGER NOT NULL,
  "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
  "providerId" TEXT,
  "pixPayload" TEXT,
  "qrCodeDataUrl" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "Payment_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "Entry"("id") ON DELETE CASCADE
);

ALTER TABLE "User"
  ADD CONSTRAINT "User_avatarImageId_fkey"
  FOREIGN KEY ("avatarImageId") REFERENCES "ImageAsset"("id") ON DELETE SET NULL;

CREATE INDEX "Entry_userId_status_idx" ON "Entry"("userId", "status");
CREATE INDEX "Entry_raffleId_status_idx" ON "Entry"("raffleId", "status");

ALTER TABLE "User" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Raffle" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Entry" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Payment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ImageAsset" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_public_user" ON "User" FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "deny_public_raffle" ON "Raffle" FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "deny_public_entry" ON "Entry" FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "deny_public_payment" ON "Payment" FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "deny_public_image" ON "ImageAsset" FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
