import { createHash } from "node:crypto";
import QRCode from "qrcode";

export type PixCharge = {
  providerId: string;
  pixPayload: string;
  qrCodeDataUrl: string;
};

export type LivePixPayment = {
  id: string;
  reference: string;
  amount: number;
  currency: string;
};

type LivePixTokenCache = {
  key: string;
  token: string;
  expiresAt: number;
};

const API_URL = "https://api.livepix.gg/v2";
const OAUTH_URL = "https://oauth.livepix.gg/oauth2/token";
const LIVEPIX_SCOPES = "account:read payments:read payments:write";
export const LIVEPIX_PAYMENT_CREATING = "livepix:creating";

let tokenCache: LivePixTokenCache | null = null;
let tokenRequest: Promise<string> | null = null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isSafeIdentifier(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 200 &&
    !/[\u0000-\u001f\u007f]/.test(value);
}

function safeProviderCode(value: unknown) {
  return typeof value === "string" && value.length <= 64 && /^[a-zA-Z0-9_.-]+$/.test(value)
    ? value
    : undefined;
}

export class LivePixApiError extends Error {
  constructor(
    readonly operation: "oauth" | "create_payment" | "get_payment" | "list_payments" | "get_account",
    readonly status: number,
  ) {
    super(`LIVEPIX_PROVIDER_ERROR_${status}`);
    this.name = "LivePixApiError";
  }
}

async function logLivePixFailure(response: Response, operation: LivePixApiError["operation"], endpoint: string) {
  let responseBody: unknown;
  try {
    responseBody = await response.clone().json();
  } catch {
    responseBody = null;
  }
  const body = isRecord(responseBody) ? responseBody : {};
  console.error("LivePix API request failed.", {
    operation,
    endpoint,
    status: response.status,
    providerRequestId: safeProviderCode(response.headers.get("x-request-id")),
    providerErrorCode: safeProviderCode(body.code),
  });
}

export function getLivePixReadiness() {
  const missingEnvironmentVariables = (["LIVEPIX_CLIENT_ID", "LIVEPIX_CLIENT_SECRET", "APP_URL"] as const)
    .filter((name) => !process.env[name]?.trim());
  if (!missingEnvironmentVariables.includes("APP_URL")) {
    try {
      const appUrl = new URL(process.env.APP_URL!);
      if (process.env.NODE_ENV === "production" && appUrl.protocol !== "https:") {
        missingEnvironmentVariables.push("APP_URL");
      }
    } catch {
      missingEnvironmentVariables.push("APP_URL");
    }
  }
  return {
    ready: missingEnvironmentVariables.length === 0,
    missingEnvironmentVariables: [...missingEnvironmentVariables],
  };
}

export function isLivePixConfigured() {
  return getLivePixReadiness().ready;
}

export function isLivePixCreationPending(providerId: string | null | undefined) {
  return providerId === LIVEPIX_PAYMENT_CREATING;
}

function requiredCredentials() {
  const clientId = process.env.LIVEPIX_CLIENT_ID?.trim();
  const clientSecret = process.env.LIVEPIX_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) throw new Error("PAGAMENTO_INDISPONIVEL");
  return { clientId, clientSecret };
}

function getApplicationUrl() {
  const rawUrl = process.env.APP_URL?.trim();
  if (!rawUrl) throw new Error("PAGAMENTO_INDISPONIVEL");
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error("LIVEPIX_INVALID_APP_URL");
  }
  if (process.env.NODE_ENV === "production" && url.protocol !== "https:") {
    throw new Error("LIVEPIX_INVALID_APP_URL");
  }
  return url;
}

async function requestAccessToken(): Promise<string> {
  const { clientId, clientSecret } = requiredCredentials();
  const cacheKey = createHash("sha256").update(`${clientId}\0${clientSecret}`).digest("hex");
  if (tokenCache?.key === cacheKey && tokenCache.expiresAt > Date.now() + 30_000) {
    return tokenCache.token;
  }
  if (tokenRequest) return tokenRequest;

  tokenRequest = (async () => {
    const body = new URLSearchParams({
      grant_type: "client_credentials",
      client_id: clientId,
      client_secret: clientSecret,
      scope: LIVEPIX_SCOPES,
    });
    const response = await fetch(OAUTH_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body,
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) {
      await logLivePixFailure(response, "oauth", "/oauth2/token");
      throw new LivePixApiError("oauth", response.status);
    }
    const data: unknown = await response.json();
    if (!isRecord(data) || typeof data.access_token !== "string" ||
        typeof data.expires_in !== "number" || data.expires_in <= 0) {
      throw new Error("LIVEPIX_INVALID_TOKEN_RESPONSE");
    }
    tokenCache = {
      key: cacheKey,
      token: data.access_token,
      expiresAt: Date.now() + data.expires_in * 1000,
    };
    return data.access_token;
  })();
  try {
    return await tokenRequest;
  } finally {
    tokenRequest = null;
  }
}

async function livePixRequest(path: string, operation: LivePixApiError["operation"], init?: RequestInit) {
  const token = await requestAccessToken();
  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      ...init?.headers,
    },
    signal: init?.signal ?? AbortSignal.timeout(12_000),
  });
  if (!response.ok) {
    await logLivePixFailure(response, operation, path);
    if (response.status === 401) tokenCache = null;
    throw new LivePixApiError(operation, response.status);
  }
  return response;
}

function parsePayment(value: unknown): LivePixPayment | null {
  if (!isRecord(value) || typeof value.id !== "string" || typeof value.reference !== "string" ||
      typeof value.amount !== "number" || !Number.isSafeInteger(value.amount) ||
      typeof value.currency !== "string") return null;
  return { id: value.id, reference: value.reference, amount: value.amount, currency: value.currency };
}

function getCheckoutUrl(value: unknown) {
  if (typeof value !== "string") throw new Error("LIVEPIX_INVALID_CHECKOUT_RESPONSE");
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("LIVEPIX_INVALID_CHECKOUT_RESPONSE");
  }
  if (url.protocol !== "https:" || url.hostname !== "checkout.livepix.gg" || url.username || url.password) {
    throw new Error("LIVEPIX_INVALID_CHECKOUT_RESPONSE");
  }
  return url.toString();
}

export function isLivePixCheckoutUrl(value: string | null | undefined): value is string {
  if (!value) return false;
  try {
    return getCheckoutUrl(value) === value;
  } catch {
    return false;
  }
}

export async function createLivePixPayment(input: {
  paymentId: string;
  amountCents: number;
}): Promise<PixCharge> {
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents < 100) {
    throw new Error("Valor inválido para criar uma cobrança Pix.");
  }
  const redirectUrl = new URL(`/payment/${encodeURIComponent(input.paymentId)}`, getApplicationUrl()).toString();
  const response = await livePixRequest("/payments", "create_payment", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ amount: input.amountCents, currency: "BRL", redirectUrl }),
    signal: AbortSignal.timeout(15_000),
  });
  const responseBody: unknown = await response.json();
  const data = isRecord(responseBody) && isRecord(responseBody.data) ? responseBody.data : null;
  if (!data || typeof data.reference !== "string" || !data.reference ||
      data.reference.length > 200) {
    throw new Error("LIVEPIX_INVALID_CHECKOUT_RESPONSE");
  }
  const checkoutUrl = getCheckoutUrl(data.redirectUrl);
  return {
    providerId: data.reference,
    pixPayload: checkoutUrl,
    qrCodeDataUrl: await QRCode.toDataURL(checkoutUrl),
  };
}

export async function getLivePixPayment(paymentId: string): Promise<LivePixPayment> {
  const response = await livePixRequest(`/payments/${encodeURIComponent(paymentId)}`, "get_payment");
  const responseBody: unknown = await response.json();
  const payment = isRecord(responseBody) ? parsePayment(responseBody.data) : null;
  if (!payment) throw new Error("LIVEPIX_INVALID_PAYMENT_RESPONSE");
  return payment;
}

export async function findReceivedLivePixPayment(reference: string): Promise<LivePixPayment | null> {
  const query = new URLSearchParams({ reference, currency: "BRL", page: "1", limit: "10" });
  const response = await livePixRequest(`/payments?${query}`, "list_payments");
  const responseBody: unknown = await response.json();
  const data = isRecord(responseBody) && Array.isArray(responseBody.data) ? responseBody.data : null;
  if (!data) throw new Error("LIVEPIX_INVALID_PAYMENT_RESPONSE");
  const candidate = data.map(parsePayment).find((payment) =>
    payment && payment.reference === reference && payment.currency === "BRL",
  );
  if (!candidate) return null;
  const details = await getLivePixPayment(candidate.id);
  if (details.id !== candidate.id || details.reference !== reference ||
      details.amount !== candidate.amount || details.currency !== "BRL") return null;
  return details;
}

export async function getLivePixAccountId() {
  const response = await livePixRequest("/account", "get_account");
  const responseBody: unknown = await response.json();
  const data = isRecord(responseBody) && isRecord(responseBody.data) ? responseBody.data : null;
  if (!data || typeof data.id !== "string") throw new Error("LIVEPIX_INVALID_ACCOUNT_RESPONSE");
  return data.id;
}

export function parseLivePixPaymentEvent(value: unknown) {
  if (!isRecord(value) || !isSafeIdentifier(value.userId) || !isSafeIdentifier(value.clientId) ||
      value.event !== "new" || !isRecord(value.resource) || value.resource.type !== "payment" ||
      !isSafeIdentifier(value.resource.id) || !isSafeIdentifier(value.resource.reference)) {
    return null;
  }
  return {
    userId: value.userId,
    clientId: value.clientId,
    paymentId: value.resource.id,
    reference: value.resource.reference,
  };
}

export function livePixPaymentMatches(payment: LivePixPayment, reference: string, amountCents: number) {
  return payment.reference === reference && payment.currency === "BRL" && payment.amount === amountCents;
}
