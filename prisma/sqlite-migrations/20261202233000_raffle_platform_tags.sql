ALTER TABLE "Raffle"
ADD COLUMN "platforms" TEXT NOT NULL DEFAULT '["STEAM"]';

UPDATE "Raffle"
SET "platforms" = CASE
  WHEN "platform" = 'EPIC' THEN '["EPIC"]'
  WHEN "platform" = 'STEAM' THEN '["STEAM"]'
  ELSE '["OTHER"]'
END;
