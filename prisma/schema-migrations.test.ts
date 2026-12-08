import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

describe("Payment provider schema migration", () => {
  const sqliteSchema = read("prisma/schema.prisma");
  const postgresSchema = read("prisma/schema.supabase.prisma");
  const migration = read("prisma/migrations/20261202220000_stripe_payments/migration.sql");
  const syncpayMigration = read("prisma/migrations/20261208170000_syncpay_pix/migration.sql");
  const platformsMigration = read("prisma/migrations/20261202233000_raffle_platform_tags/migration.sql");
  const sqlitePlatformsMigration = read("prisma/sqlite-migrations/20261202233000_raffle_platform_tags.sql");
  const lifecycleMigration = read("prisma/migrations/20261203000000_raffle_deadlines_refunds/migration.sql");
  const sqliteLifecycleMigration = read("prisma/sqlite-migrations/20261203000000_raffle_deadlines_refunds.sql");
  const vercelConfig = JSON.parse(read("vercel.json")) as {
    crons: Array<{ path: string; schedule: string }>;
  };

  it.each([
    ["SQLite", sqliteSchema],
    ["PostgreSQL", postgresSchema],
  ])("declares Payment.provider in the %s Prisma schema", (_database, schema) => {
    const paymentModel = schema.match(/model Payment \{([\s\S]*?)\n\}/)?.[1];

    expect(paymentModel).toBeDefined();
    expect(paymentModel).toMatch(/^\s*provider\s+String\?/m);
  });

  it("converts existing external provider references to legacy without dropping payment data", () => {
    expect(migration).toMatch(/UPDATE "Payment"\s+SET "provider" = 'LEGACY'/);
    expect(migration).toMatch(/WHERE "provider" IS NOT NULL AND "provider" <> 'STRIPE'/);
    expect(migration).not.toMatch(/DROP COLUMN|DELETE FROM "Payment"/i);
  });

  it("does not keep retired checkout payload fields in the current Prisma models", () => {
    for (const schema of [sqliteSchema, postgresSchema]) {
      const paymentModel = schema.match(/model Payment \{([\s\S]*?)\n\}/)?.[1] ?? "";
      expect(paymentModel).not.toMatch(/pixPayload|qrCodeDataUrl/);
      expect(paymentModel).toMatch(/^\s*pixCode\s+String\?/m);
      expect(paymentModel).toMatch(/^\s*providerRefundId\s+String\?/m);
    }
  });

  it("adds SyncPay fields and retires only pending Stripe test payments", () => {
    expect(syncpayMigration).toMatch(/ADD VALUE 'DISPUTED'/);
    expect(syncpayMigration).toMatch(/ADD COLUMN "pixCode" TEXT/);
    expect(syncpayMigration).toMatch(/ADD COLUMN "providerRefundId" TEXT/);
    expect(syncpayMigration).toMatch(/SET "status" = 'FAILED',\s+"provider" = 'LEGACY',\s+"providerId" = NULL\s+WHERE "provider" = 'STRIPE' AND "status" = 'PENDING'/);
    expect(syncpayMigration).toMatch(/SET "provider" = 'LEGACY'\s+WHERE "provider" = 'STRIPE'/);
    expect(syncpayMigration).not.toMatch(/DROP COLUMN|DELETE FROM "Payment"/i);
  });

  it.each([
    ["SQLite", sqliteSchema],
    ["PostgreSQL", postgresSchema],
  ])("adds platform tag storage without removing the legacy field from the %s schema", (_database, schema) => {
    const raffleModel = schema.match(/model Raffle \{([\s\S]*?)\n\}/)?.[1] ?? "";
    expect(raffleModel).toMatch(/^\s*platform\s+String\s+@default\("STEAM"\)/m);
    expect(raffleModel).toMatch(/^\s*platforms\s+String\s+@default\("\[\\"STEAM\\"\]"\)/m);
  });

  it("backfills existing platform values in additive PostgreSQL and SQLite migrations", () => {
    for (const sql of [platformsMigration, sqlitePlatformsMigration]) {
      expect(sql).toMatch(/ADD COLUMN "platforms" TEXT NOT NULL DEFAULT '\["STEAM"\]'/);
      expect(sql).toMatch(/WHEN "platform" = 'EPIC' THEN '\["EPIC"\]'/);
      expect(sql).toMatch(/WHEN "platform" = 'STEAM' THEN '\["STEAM"\]'/);
      expect(sql).toMatch(/ELSE '\["OTHER"\]'/);
      expect(sql).not.toMatch(/DROP COLUMN|DELETE FROM "Raffle"/i);
    }
  });

  it.each([
    ["SQLite", sqliteSchema],
    ["PostgreSQL", postgresSchema],
  ])("includes raffle/payment deadline and refund state fields in the %s schema", (_database, schema) => {
    expect(schema).toMatch(/^\s*endsAt\s+DateTime\?/m);
    expect(schema).toMatch(/^\s*expiresAt\s+DateTime\?/m);
    expect(schema).toMatch(/^\s*expiredAt\s+DateTime\?/m);
    expect(schema).toMatch(/^\s*raffleId\s+String\?/m);
    expect(schema).toMatch(/^\s*CANCELLED$/m);
    expect(schema).toMatch(/^\s*REFUND_PENDING$/m);
    expect(schema).toMatch(/^\s*REFUNDED$/m);
  });

  it("adds deadline columns and refund states without destructive changes in either migration", () => {
    expect(lifecycleMigration).toMatch(/ADD COLUMN "endsAt"/);
    expect(lifecycleMigration).toMatch(/ADD COLUMN "expiresAt"/);
    expect(lifecycleMigration).toMatch(/ADD COLUMN "expiredAt"/);
    expect(lifecycleMigration).toMatch(/ADD VALUE IF NOT EXISTS 'REFUND_PENDING'/);
    expect(sqliteLifecycleMigration).toMatch(/ADD COLUMN "endsAt"/);
    expect(sqliteLifecycleMigration).toMatch(/ADD COLUMN "expiresAt"/);
    for (const sql of [lifecycleMigration, sqliteLifecycleMigration]) {
      expect(sql).toMatch(/UPDATE "Entry"/);
      expect(sql).toMatch(/UPDATE "Payment"/);
      expect(sql).not.toMatch(/DROP TABLE|DROP COLUMN|DELETE FROM/i);
    }
  });

  it("uses a single daily protected reservation-expiry cron compatible with Vercel Hobby", () => {
    expect(vercelConfig.crons).toEqual([
      { path: "/api/cron/expire-reservations", schedule: "0 5 * * *" },
    ]);
  });
});
