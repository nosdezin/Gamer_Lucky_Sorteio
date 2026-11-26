import { createHmac } from "node:crypto";
import { verifySyncPaySignature } from "@/lib/payments";

describe("Sync Pay webhook signature", () => {
  const originalSecret = process.env.SYNCPAY_WEBHOOK_SECRET;
  afterEach(() => {
    if (originalSecret === undefined) delete process.env.SYNCPAY_WEBHOOK_SECRET;
    else process.env.SYNCPAY_WEBHOOK_SECRET = originalSecret;
  });

  it("accepts a matching SHA-256 HMAC and rejects altered or unsigned requests", () => {
    const body = '{"reference_id":"payment-1","status":"paid"}';
    process.env.SYNCPAY_WEBHOOK_SECRET = "test-webhook-secret";
    const signature = createHmac("sha256", process.env.SYNCPAY_WEBHOOK_SECRET).update(body).digest("hex");
    expect(verifySyncPaySignature(body, `sha256=${signature}`)).toBe(true);
    expect(verifySyncPaySignature(`${body} `, `sha256=${signature}`)).toBe(false);
    expect(verifySyncPaySignature(body, null)).toBe(false);
    delete process.env.SYNCPAY_WEBHOOK_SECRET;
    expect(verifySyncPaySignature(body, `sha256=${signature}`)).toBe(false);
  });
});
