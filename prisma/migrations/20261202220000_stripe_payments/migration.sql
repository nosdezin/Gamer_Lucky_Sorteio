-- Keep external payment references intact; prior-provider records require manual reconciliation.
UPDATE "Payment"
SET "provider" = 'LEGACY'
WHERE "provider" IS NOT NULL AND "provider" <> 'STRIPE' AND "provider" <> 'LEGACY';
