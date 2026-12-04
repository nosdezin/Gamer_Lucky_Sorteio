import Stripe from "stripe";

export const STRIPE_PAYMENT_CREATING = "stripe:creating";
export const STRIPE_IDEMPOTENCY_RETRY_WINDOW_MS = 23 * 60 * 60 * 1000;

let stripeClient: Stripe | null = null;
let stripeClientKey: string | null = null;

function getStripeClient() {
  const secretKey = process.env.STRIPE_SECRET_KEY?.trim();
  if (!secretKey) throw new Error("PAGAMENTO_INDISPONIVEL");
  if (!stripeClient || stripeClientKey !== secretKey) {
    stripeClient = new Stripe(secretKey);
    stripeClientKey = secretKey;
  }
  return stripeClient;
}

export function getStripeReadiness() {
  const missingEnvironmentVariables = [
    "STRIPE_SECRET_KEY",
    "STRIPE_WEBHOOK_SECRET",
    "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY",
  ].filter((name) => !process.env[name]?.trim());
  return { ready: missingEnvironmentVariables.length === 0, missingEnvironmentVariables };
}

export function isStripeConfigured() {
  return getStripeReadiness().ready;
}

export function isStripeCreationPending(providerId: string | null | undefined) {
  return providerId === STRIPE_PAYMENT_CREATING;
}

export function isStripeCreationRetryExpired(updatedAt: Date) {
  return Date.now() - updatedAt.getTime() >= STRIPE_IDEMPOTENCY_RETRY_WINDOW_MS;
}

function safeStripeCode(value: unknown) {
  return typeof value === "string" && /^[a-zA-Z0-9_.-]{1,64}$/.test(value) ? value : undefined;
}

export class StripePaymentError extends Error {
  constructor(
    readonly operation: "create_payment_intent" | "retrieve_payment_intent" | "cancel_payment_intent" | "refund_payment_intent",
    readonly statusCode: number | null,
    readonly code?: string,
  ) {
    super(`STRIPE_PROVIDER_ERROR_${statusCode ?? "UNKNOWN"}`);
    this.name = "StripePaymentError";
  }
}

function logStripeError(error: unknown, operation: StripePaymentError["operation"]) {
  const stripeError = error instanceof Stripe.errors.StripeError ? error : null;
  console.error("Stripe payment request failed.", {
    operation,
    status: stripeError?.statusCode ?? null,
    providerErrorCode: safeStripeCode(stripeError?.code),
    requestId: safeStripeCode(stripeError?.requestId),
  });
}

async function stripeOperation<T>(
  operation: StripePaymentError["operation"],
  run: (stripe: Stripe) => Promise<T>,
): Promise<T> {
  try {
    return await run(getStripeClient());
  } catch (error) {
    if (error instanceof Stripe.errors.StripeError) {
      logStripeError(error, operation);
      throw new StripePaymentError(operation, error.statusCode ?? null, safeStripeCode(error.code));
    }
    throw error;
  }
}

export type StripePaymentIntent = {
  id: string;
  amount: number;
  amountReceived: number;
  currency: string;
  status: Stripe.PaymentIntent.Status;
  clientSecret: string | null;
  paymentMethodTypes: string[];
  paymentId: string | null;
  userId: string | null;
  succeededAt: Date | null;
};

function mapPaymentIntent(intent: Stripe.PaymentIntent): StripePaymentIntent {
  return {
    id: intent.id,
    amount: intent.amount,
    amountReceived: intent.amount_received,
    currency: intent.currency,
    status: intent.status,
    clientSecret: intent.client_secret,
    paymentMethodTypes: intent.payment_method_types,
    paymentId: intent.metadata.paymentId || null,
    userId: intent.metadata.userId || null,
    succeededAt: typeof intent.latest_charge === "object" && intent.latest_charge
      ? new Date(intent.latest_charge.created * 1000)
      : null,
  };
}

export async function createStripePaymentIntent(input: {
  paymentId: string;
  userId: string;
  amountCents: number;
}) {
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents < 50) {
    throw new Error("Valor inválido para criar uma cobrança.");
  }
  return stripeOperation("create_payment_intent", async (stripe) => {
    const intent = await stripe.paymentIntents.create({
      amount: input.amountCents,
      currency: "brl",
      allowed_payment_method_types: ["card", "pix"],
      metadata: { paymentId: input.paymentId, userId: input.userId },
      description: `Gamer Lucky - pagamento ${input.paymentId}`,
    }, {
      idempotencyKey: `gamer-lucky-payment-${input.paymentId}`,
    });
    if (!intent.client_secret) throw new Error("STRIPE_PAYMENT_INTENT_MISSING_CLIENT_SECRET");
    return { providerId: intent.id, clientSecret: intent.client_secret };
  });
}

export async function getStripePaymentIntent(providerId: string) {
  return stripeOperation("retrieve_payment_intent", async (stripe) =>
    mapPaymentIntent(await stripe.paymentIntents.retrieve(providerId, { expand: ["latest_charge"] })));
}

export async function cancelStripePaymentIntent(providerId: string) {
  return stripeOperation("cancel_payment_intent", async (stripe) =>
    mapPaymentIntent(await stripe.paymentIntents.cancel(providerId, {}, {
      idempotencyKey: `gamer-lucky-cancel-${providerId}`,
    })));
}

export async function refundStripePaymentIntent(providerId: string, paymentId: string) {
  return stripeOperation("refund_payment_intent", async (stripe) => {
    const refund = await stripe.refunds.create({
      payment_intent: providerId,
      reason: "requested_by_customer",
      metadata: { paymentId },
    }, {
      idempotencyKey: `gamer-lucky-refund-${paymentId}`,
    });
    return { id: refund.id, status: refund.status ?? "pending" };
  });
}

export async function verifyStripeWebhook(rawBody: string, signature: string | null) {
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!process.env.STRIPE_SECRET_KEY?.trim() || !webhookSecret || !signature) {
    throw new Error("STRIPE_WEBHOOK_NOT_CONFIGURED");
  }
  try {
    return getStripeClient().webhooks.constructEvent(rawBody, signature, webhookSecret);
  } catch {
    throw new Error("STRIPE_WEBHOOK_SIGNATURE_INVALID");
  }
}

export function stripePaymentMatches(
  intent: StripePaymentIntent,
  payment: { id: string; userId: string | null; providerId: string | null; amountCents: number },
) {
  return intent.id === payment.providerId &&
    intent.paymentId === payment.id &&
    intent.userId === payment.userId &&
    intent.currency === "brl" &&
    intent.amount === payment.amountCents;
}
