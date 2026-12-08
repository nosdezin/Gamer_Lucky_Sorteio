import { createHmac, timingSafeEqual } from "node:crypto";

const API_BASE_URL = "https://api.syncpayments.com.br";
const TOKEN_REFRESH_MARGIN_MS = 60_000;

type SyncPayToken = {
  accessToken: string;
  expiresAt: number;
  clientId: string;
  clientSecret: string;
};

let cachedToken: SyncPayToken | null = null;
let tokenRequest: Promise<string> | null = null;

export const SYNCPAY_PAYMENT_CREATING = "syncpay:creating";

export class SyncPayError extends Error {
  constructor(
    readonly operation: "authenticate" | "create_pix" | "refund",
    readonly statusCode: number | null,
    readonly code?: string,
  ) {
    super(`SYNCPAY_PROVIDER_ERROR_${statusCode ?? "UNKNOWN"}`);
    this.name = "SyncPayError";
  }
}

export function getSyncPayReadiness() {
  const missingEnvironmentVariables = [
    "SYNCPAY_CLIENT_ID",
    "SYNCPAY_CLIENT_SECRET",
    "SYNCPAY_TRANSACTION_WEBHOOK_SECRET",
    "SYNCPAY_REFUND_WEBHOOK_SECRET",
  ].filter((name) => !process.env[name]?.trim());
  return { ready: missingEnvironmentVariables.length === 0, missingEnvironmentVariables };
}

export function isSyncPayConfigured() {
  return getSyncPayReadiness().ready;
}

export function isSyncPayCreationPending(providerId: string | null | undefined) {
  return providerId === SYNCPAY_PAYMENT_CREATING;
}

function getCredentials() {
  const clientId = process.env.SYNCPAY_CLIENT_ID?.trim();
  const clientSecret = process.env.SYNCPAY_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) throw new Error("SYNCPAY_NOT_CONFIGURED");
  return { clientId, clientSecret };
}

async function getAccessToken() {
  const { clientId, clientSecret } = getCredentials();
  if (
    cachedToken &&
    cachedToken.clientId === clientId &&
    cachedToken.clientSecret === clientSecret &&
    cachedToken.expiresAt > Date.now() + TOKEN_REFRESH_MARGIN_MS
  ) return cachedToken.accessToken;
  if (tokenRequest) return tokenRequest;

  tokenRequest = (async () => {
    const response = await fetch(`${API_BASE_URL}/api/partner/v1/auth-token`, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({ client_id: clientId, client_secret: clientSecret }),
    });
    const result: unknown = await response.json().catch(() => null);
    if (!response.ok) throw new SyncPayError("authenticate", response.status);
    if (
      !result || typeof result !== "object" ||
      !("access_token" in result) || typeof result.access_token !== "string" ||
      !("expires_in" in result) || typeof result.expires_in !== "number" ||
      !Number.isFinite(result.expires_in) || result.expires_in <= 0
    ) throw new SyncPayError("authenticate", response.status);

    cachedToken = {
      accessToken: result.access_token,
      expiresAt: Date.now() + result.expires_in * 1000,
      clientId,
      clientSecret,
    };
    return result.access_token;
  })();

  try {
    return await tokenRequest;
  } finally {
    tokenRequest = null;
  }
}

async function syncPayRequest<T>(
  operation: SyncPayError["operation"],
  path: string,
  init: RequestInit,
): Promise<T> {
  const accessToken = await getAccessToken();
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      ...init.headers,
    },
  });
  const result: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const code = result && typeof result === "object" && "error" in result &&
      typeof result.error === "string" && /^[a-z0-9_]{1,64}$/i.test(result.error)
      ? result.error
      : undefined;
    throw new SyncPayError(operation, response.status, code);
  }
  return result as T;
}

export async function createSyncPayPixCharge(input: {
  amountCents: number;
  description: string;
  customerName: string;
  customerEmail: string;
}) {
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents < 100) {
    throw new Error("Valor inválido para criar uma cobrança Pix.");
  }
  const result = await syncPayRequest<{
    pix_code?: unknown;
    identifier?: unknown;
  }>("create_pix", "/api/partner/v1/cash-in", {
    method: "POST",
    body: JSON.stringify({
      amount: input.amountCents / 100,
      description: input.description,
      client: {
        name: input.customerName,
        email: input.customerEmail,
      },
    }),
  });
  if (typeof result?.identifier !== "string" || typeof result.pix_code !== "string" || !result.pix_code) {
    throw new SyncPayError("create_pix", null);
  }
  return { providerId: result.identifier, pixCode: result.pix_code };
}

export async function requestSyncPayRefund(providerId: string) {
  const result = await syncPayRequest<{
    data?: { code?: unknown; status?: unknown };
  }>("refund", `/api/partner/v1/transaction/${encodeURIComponent(providerId)}/refund`, {
    method: "POST",
    body: JSON.stringify({
      reason: "buyer_withdrawal",
      reason_details: "Participante solicitou o reembolso pelo Gamer Lucky.",
    }),
  });
  if (typeof result?.data?.code !== "string" || typeof result.data.status !== "string") {
    throw new SyncPayError("refund", null);
  }
  return { code: result.data.code, status: result.data.status };
}

export function verifySyncPayWebhook(rawBody: string, signature: string | null, eventHeader: string | null) {
  const eventName = eventHeader?.trim().toLowerCase();
  const secret = eventName?.startsWith("transaction.")
    ? process.env.SYNCPAY_TRANSACTION_WEBHOOK_SECRET?.trim()
    : eventName?.startsWith("refund.")
      ? process.env.SYNCPAY_REFUND_WEBHOOK_SECRET?.trim()
      : null;
  if (!secret || !signature) throw new Error("SYNCPAY_WEBHOOK_NOT_CONFIGURED");

  const parts = new Map(
    signature.split(",").map((part) => {
      const separator = part.indexOf("=");
      return separator < 0 ? ["", ""] : [part.slice(0, separator).trim(), part.slice(separator + 1).trim()];
    }),
  );
  const timestamp = parts.get("t");
  const receivedHex = parts.get("v1");
  if (!timestamp || !/^\d+$/.test(timestamp) || !receivedHex || !/^[a-f0-9]{64}$/i.test(receivedHex)) {
    throw new Error("SYNCPAY_WEBHOOK_SIGNATURE_INVALID");
  }
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) {
    throw new Error("SYNCPAY_WEBHOOK_SIGNATURE_INVALID");
  }

  const expected = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest();
  const received = Buffer.from(receivedHex, "hex");
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
    throw new Error("SYNCPAY_WEBHOOK_SIGNATURE_INVALID");
  }

  let event: unknown;
  try {
    event = JSON.parse(rawBody);
  } catch {
    throw new Error("SYNCPAY_WEBHOOK_INVALID_BODY");
  }
  if (
    !event || typeof event !== "object" || !("event" in event) ||
    typeof event.event !== "string" || !("event_id" in event) ||
    (eventName?.startsWith("transaction.") && !event.event.startsWith("transaction.")) ||
    (eventName?.startsWith("refund.") && !event.event.startsWith("refund."))
  ) {
    throw new Error("SYNCPAY_WEBHOOK_INVALID_BODY");
  }
  return event;
}
