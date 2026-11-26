import { createHmac, timingSafeEqual } from "node:crypto";
import QRCode from "qrcode";

export type PixCharge = { providerId: string; pixPayload: string; qrCodeDataUrl: string };

export function isSyncPayConfigured() {
  return Boolean(process.env.SYNCPAY_CREATE_PAYMENT_URL && process.env.SYNCPAY_API_TOKEN);
}

export async function createSyncPayCharge(input: {
  paymentId: string;
  amountCents: number;
  description: string;
}): Promise<PixCharge> {
  const url = process.env.SYNCPAY_CREATE_PAYMENT_URL;
  const token = process.env.SYNCPAY_API_TOKEN;
  if (!url || !token) throw new Error("PAGAMENTO_INDISPONIVEL");

  let endpoint: URL;
  try {
    endpoint = new URL(url);
  } catch {
    throw new Error("Configuração inválida: SYNCPAY_CREATE_PAYMENT_URL.");
  }
  if (endpoint.protocol !== "https:" && process.env.NODE_ENV === "production") {
    throw new Error("A URL de pagamentos deve usar HTTPS em produção.");
  }

  const response = await fetch(endpoint, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      amount: input.amountCents / 100,
      currency: "BRL",
      reference_id: input.paymentId,
      description: input.description,
    }),
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error("Não foi possível gerar a cobrança no Sync Pay.");
  const data: unknown = await response.json();
  if (!data || typeof data !== "object") throw new Error("Resposta inválida do provedor de pagamento.");
  const result = data as Record<string, unknown>;
  if (typeof result.id !== "string" || typeof result.qr_code !== "string" || !result.qr_code.trim()) {
    throw new Error("Resposta inválida do provedor de pagamento.");
  }
  const qrCodeDataUrl = await QRCode.toDataURL(result.qr_code);
  return { providerId: result.id, pixPayload: result.qr_code, qrCodeDataUrl };
}

export function verifySyncPaySignature(rawBody: string, signature: string | null) {
  const secret = process.env.SYNCPAY_WEBHOOK_SECRET;
  if (!secret || !signature) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  const supplied = signature.replace(/^sha256=/, "");
  const expectedBuffer = Buffer.from(expected, "hex");
  const suppliedBuffer = Buffer.from(supplied, "hex");
  return expectedBuffer.length === suppliedBuffer.length && timingSafeEqual(expectedBuffer, suppliedBuffer);
}
