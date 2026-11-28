import { createHmac } from "node:crypto";
import { verifyAbacatePayWebhook } from "@/lib/payments";

describe("AbacatePay webhook signature", () => {
  const originalSecret = process.env.ABACATEPAY_WEBHOOK_SECRET;
  const originalPublicKey = process.env.ABACATEPAY_WEBHOOK_PUBLIC_KEY;
  afterEach(() => {
    if (originalSecret === undefined) delete process.env.ABACATEPAY_WEBHOOK_SECRET;
    else process.env.ABACATEPAY_WEBHOOK_SECRET = originalSecret;
    if (originalPublicKey === undefined) delete process.env.ABACATEPAY_WEBHOOK_PUBLIC_KEY;
    else process.env.ABACATEPAY_WEBHOOK_PUBLIC_KEY = originalPublicKey;
  });
  it("accepts matching secret and base64 SHA-256 HMAC", () => {
    const body = '{"reference_id":"payment-1","status":"paid"}';
    process.env.ABACATEPAY_WEBHOOK_SECRET = "test-webhook-secret-with-at-least-32-chars";
    process.env.ABACATEPAY_WEBHOOK_PUBLIC_KEY = "abacate-public-signing-key";
    const signature = createHmac("sha256", process.env.ABACATEPAY_WEBHOOK_PUBLIC_KEY).update(body).digest("base64");
    expect(verifyAbacatePayWebhook(body, process.env.ABACATEPAY_WEBHOOK_SECRET, signature)).toBe(true);
    expect(verifyAbacatePayWebhook(`${body} `, process.env.ABACATEPAY_WEBHOOK_SECRET, signature)).toBe(false);
    expect(verifyAbacatePayWebhook(body, "wrong-secret", signature)).toBe(false);
    expect(verifyAbacatePayWebhook(body, process.env.ABACATEPAY_WEBHOOK_SECRET, null)).toBe(false);
  });
});
