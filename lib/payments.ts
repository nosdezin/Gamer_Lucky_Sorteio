import { createHmac, timingSafeEqual } from "node:crypto";
import QRCode from "qrcode";

export type PixCharge = { providerId: string; pixPayload: string; qrCodeDataUrl: string };

export function isAbacatePayConfigured() {
  return Boolean(
    process.env.ABACATEPAY_API_TOKEN &&
    process.env.ABACATEPAY_WEBHOOK_SECRET &&
    process.env.ABACATEPAY_WEBHOOK_PUBLIC_KEY,
  );
}

export async function createAbacatePayCharge(input: {
  paymentId: string;
  amountCents: number;
  description: string;
}): Promise<PixCharge> {
  const token = process.env.ABACATEPAY_API_TOKEN;
  if (!token || !process.env.ABACATEPAY_WEBHOOK_SECRET || !process.env.ABACATEPAY_WEBHOOK_PUBLIC_KEY) {
    throw new Error("PAGAMENTO_INDISPONIVEL");
  }
  const endpoint = "https://api.abacatepay.com/v2/transparents/create";
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      method: "PIX",
      data: {
        amount: input.amountCents,
        externalId: input.paymentId,
        description: input.description.slice(0, 500),
        expiresIn: 3600,
        metadata: { paymentId: input.paymentId },
      },
    }),
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error("Não foi possível gerar a cobrança no AbacatePay.");
  const data: unknown = await response.json();
  if (!data || typeof data !== "object") throw new Error("Resposta inválida do provedor de pagamento.");
  const envelope = data as { success?: boolean; data?: Record<string, unknown>; error?: unknown };
  if (!envelope.success || !envelope.data) throw new Error("Resposta inválida do provedor de pagamento.");
  const result = envelope.data;
  if (typeof result.id !== "string" || typeof result.brCode !== "string" || !result.brCode.trim()) {
    throw new Error("Resposta inválida do provedor de pagamento.");
  }
  const qrCodeDataUrl =
    typeof result.brCodeBase64 === "string" && result.brCodeBase64.startsWith("data:image/")
      ? result.brCodeBase64
      : await QRCode.toDataURL(result.brCode);
  return { providerId: result.id, pixPayload: result.brCode, qrCodeDataUrl };
}

export function verifyAbacatePayWebhook(rawBody: string, secret: string | null, signature: string | null) {
  const configuredSecret = process.env.ABACATEPAY_WEBHOOK_SECRET;
  const publicKey = process.env.ABACATEPAY_WEBHOOK_PUBLIC_KEY;
  if (!configuredSecret || !publicKey || !secret || !signature) return false;
  const secretBuffer = Buffer.from(configuredSecret);
  const receivedSecretBuffer = Buffer.from(secret);
  if (secretBuffer.length !== receivedSecretBuffer.length || !timingSafeEqual(secretBuffer, receivedSecretBuffer)) return false;
  const expected = createHmac("sha256", publicKey).update(rawBody).digest("base64");
  const expectedBuffer = Buffer.from(expected);
  const receivedBuffer = Buffer.from(signature);
  return expectedBuffer.length === receivedBuffer.length && timingSafeEqual(expectedBuffer, receivedBuffer);
}
