import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import QRCode from "qrcode";

export type PixCharge = { providerId: string; pixPayload: string; qrCodeDataUrl: string };

type MercadoPagoOrder = {
  id: string;
  type?: string;
  external_reference?: string;
  total_amount?: string;
  status?: string;
  status_detail?: string;
  transactions?: {
    payments?: Array<{
      amount?: string;
      status?: string;
      status_detail?: string;
      payment_method?: {
        qr_code?: string;
        qr_code_base64?: string;
      };
    }>;
  };
};

const API_URL = "https://api.mercadopago.com/v1/orders";

type MercadoPagoOperation = "create_order" | "get_order" | "cancel_order";

function safeErrorCode(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 64 || !/^[a-zA-Z0-9_.-]+$/.test(value)) return undefined;
  return value;
}

async function logMercadoPagoResponseFailure(
  response: Response,
  operation: MercadoPagoOperation,
  endpoint: string,
) {
  let responseBody: unknown;
  try {
    responseBody = await response.clone().json();
  } catch {
    responseBody = null;
  }

  const body = isRecord(responseBody) ? responseBody : {};
  const causes = Array.isArray(body.cause) ? body.cause : [];
  const causeCodes = causes
    .map((cause) => isRecord(cause) ? safeErrorCode(cause.code) : undefined)
    .filter((code): code is string => Boolean(code))
    .slice(0, 5);
  const requestId = response.headers.get("x-request-id");
  console.error("Mercado Pago API request failed.", {
    operation,
    endpoint,
    status: response.status,
    providerRequestId: requestId && /^[a-zA-Z0-9_.-]{1,80}$/.test(requestId) ? requestId : undefined,
    providerErrorCode: safeErrorCode(body.error),
    causeCodes,
    messageCategory: typeof body.message === "string" && /unauthori[sz]ed|invalid credentials/i.test(body.message)
      ? "invalid_credentials"
      : undefined,
  });
}

export function getMercadoPagoReadiness() {
  const missingEnvironmentVariables = (["MP_ACCESS_TOKEN", "MP_WEBHOOK_SECRET"] as const)
    .filter((name) => !process.env[name]?.trim());
  return {
    ready: missingEnvironmentVariables.length === 0,
    missingEnvironmentVariables: [...missingEnvironmentVariables],
  };
}

export function isMercadoPagoConfigured() {
  return getMercadoPagoReadiness().ready;
}

export function getMercadoPagoApiReadiness() {
  const missingEnvironmentVariables = process.env.MP_ACCESS_TOKEN?.trim() ? [] : ["MP_ACCESS_TOKEN"];
  return {
    ready: missingEnvironmentVariables.length === 0,
    missingEnvironmentVariables,
  };
}

export function isMercadoPagoApiConfigured() {
  return getMercadoPagoApiReadiness().ready;
}

function getAccessToken() {
  const token = process.env.MP_ACCESS_TOKEN?.trim();
  if (!token) throw new Error("PAGAMENTO_INDISPONIVEL");
  return token;
}

function formatAmount(amountCents: number) {
  return (amountCents / 100).toFixed(2);
}

function getIdempotencyKey(scope: string, identifier: string) {
  const digest = createHash("sha256").update(`gamer-lucky:${scope}:${identifier}`).digest("hex").slice(0, 32).split("");
  digest[12] = "5";
  digest[16] = ((Number.parseInt(digest[16], 16) & 0x3) | 0x8).toString(16);
  const hex = digest.join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export async function createMercadoPagoPixOrder(input: {
  paymentId: string;
  amountCents: number;
  description: string;
  payerEmail: string;
}): Promise<PixCharge> {
  const token = getAccessToken();
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents < 100) {
    throw new Error("Valor inválido para criar uma cobrança Pix.");
  }
  const amount = formatAmount(input.amountCents);
  const response = await fetch(API_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "X-Idempotency-Key": getIdempotencyKey("payment", input.paymentId),
    },
    body: JSON.stringify({
      type: "online",
      total_amount: amount,
      external_reference: input.paymentId,
      processing_mode: "automatic",
      description: input.description.slice(0, 250),
      transactions: {
        payments: [{
          amount,
          payment_method: { id: "pix", type: "bank_transfer" },
          expiration_time: "PT2H",
        }],
      },
      payer: { email: input.payerEmail },
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    await logMercadoPagoResponseFailure(response, "create_order", "/v1/orders");
    throw new Error(`MERCADO_PAGO_PROVIDER_ERROR_${response.status}`);
  }
  const data: unknown = await response.json();
  if (!isRecord(data) || typeof data.id !== "string") {
    throw new Error("Resposta inválida ao criar Order no Mercado Pago.");
  }

  const payments = isRecord(data.transactions) && Array.isArray(data.transactions.payments)
    ? data.transactions.payments
    : [];
  const firstPayment = payments[0];
  const paymentMethod = isRecord(firstPayment) && isRecord(firstPayment.payment_method)
    ? firstPayment.payment_method
    : null;
  const pixPayload = paymentMethod && typeof paymentMethod.qr_code === "string"
    ? paymentMethod.qr_code
    : "";
  const qrBase64 = paymentMethod && typeof paymentMethod.qr_code_base64 === "string"
    ? paymentMethod.qr_code_base64
    : "";
  if (!pixPayload) throw new Error("O Mercado Pago não retornou o código Pix da Order.");
  const qrCodeDataUrl = qrBase64
    ? `data:image/png;base64,${qrBase64.replace(/^data:image\/png;base64,/, "")}`
    : await QRCode.toDataURL(pixPayload);
  return { providerId: data.id, pixPayload, qrCodeDataUrl };
}

export async function getMercadoPagoOrder(orderId: string): Promise<MercadoPagoOrder> {
  const token = getAccessToken();
  const response = await fetch(`${API_URL}/${encodeURIComponent(orderId)}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) {
    await logMercadoPagoResponseFailure(response, "get_order", "/v1/orders/{id}");
    throw new Error(`MERCADO_PAGO_PROVIDER_ERROR_${response.status}`);
  }
  const data: unknown = await response.json();
  if (!isRecord(data) || typeof data.id !== "string") {
    throw new Error("Resposta inválida ao consultar Order no Mercado Pago.");
  }
  return data as MercadoPagoOrder;
}

export async function cancelMercadoPagoOrder(orderId: string): Promise<MercadoPagoOrder> {
  const token = getAccessToken();
  const response = await fetch(`${API_URL}/${encodeURIComponent(orderId)}/cancel`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "X-Idempotency-Key": getIdempotencyKey("cancel", orderId),
    },
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) {
    await logMercadoPagoResponseFailure(response, "cancel_order", "/v1/orders/{id}/cancel");
    if (response.status === 409) {
      const currentOrder = await getMercadoPagoOrder(orderId);
      if (["canceled", "cancelled"].includes(currentOrder.status ?? "")) return currentOrder;
      return currentOrder;
    }
    throw new Error(`MERCADO_PAGO_PROVIDER_ERROR_${response.status}`);
  }
  const data: unknown = await response.json();
  if (!isRecord(data) || typeof data.id !== "string") {
    throw new Error("Resposta inválida ao cancelar Order no Mercado Pago.");
  }
  return data as MercadoPagoOrder;
}

export function verifyMercadoPagoWebhook(input: {
  signature: string | null;
  requestId: string | null;
  dataId: string | null;
  secret?: string;
  now?: number;
}) {
  const secret = input.secret ?? process.env.MP_WEBHOOK_SECRET;
  if (!secret || !input.signature) return false;
  let timestamp: string | undefined;
  let receivedHash: string | undefined;
  for (const part of input.signature.split(",")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    const key = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    if (key === "ts") timestamp = value;
    if (key === "v1") receivedHash = value;
  }
  if (!timestamp || !/^\d+$/.test(timestamp) || !receivedHash || !/^[a-f0-9]{64}$/i.test(receivedHash)) return false;
  const ts = Number(timestamp);
  if (!Number.isSafeInteger(ts) || Math.abs((input.now ?? Date.now()) - ts * 1000) > 5 * 60 * 1000) return false;

  const parts: string[] = [];
  if (input.dataId) parts.push(`id:${input.dataId.toLowerCase()}`);
  if (input.requestId) parts.push(`request-id:${input.requestId}`);
  parts.push(`ts:${timestamp}`);
  const manifest = `${parts.join(";")};`;
  const expectedHash = createHmac("sha256", secret).update(manifest).digest("hex");
  const expectedBuffer = Buffer.from(expectedHash, "hex");
  const receivedBuffer = Buffer.from(receivedHash, "hex");
  return expectedBuffer.length === receivedBuffer.length && timingSafeEqual(expectedBuffer, receivedBuffer);
}

export function isMercadoPagoOrderPaid(order: MercadoPagoOrder, expectedAmountCents: number) {
  if (order.status !== "processed" || order.status_detail !== "accredited") return false;
  const payments = order.transactions?.payments;
  if (!payments?.length) return false;
  const expectedAmount = formatAmount(expectedAmountCents);
  return payments.length === 1 &&
    payments[0].status === "processed" &&
    payments[0].status_detail === "accredited" &&
    payments[0].amount === expectedAmount;
}

export function isMercadoPagoOrderTerminalFailure(order: MercadoPagoOrder) {
  return ["canceled", "cancelled", "expired", "failed", "rejected"].includes(order.status ?? "");
}
