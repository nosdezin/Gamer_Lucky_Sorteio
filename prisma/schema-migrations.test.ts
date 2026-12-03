import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

describe("Payment provider schema migration", () => {
  const sqliteSchema = read("prisma/schema.prisma");
  const postgresSchema = read("prisma/schema.supabase.prisma");
  const migration = read("prisma/migrations/20261202220000_stripe_payments/migration.sql");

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
    }
  });
});
