import {
  createStripePaymentIntent,
  getStripeReadiness,
  isStripeCreationRetryExpired,
  stripePaymentMatches,
  verifyStripeWebhook,
} from "@/lib/payments";

const mockCreate = jest.fn();
const mockRetrieve = jest.fn();
const mockCancel = jest.fn();
const mockConstructEvent = jest.fn();

jest.mock("stripe", () => {
  class MockStripeError extends Error {
    statusCode = 400;
    code = "invalid_request_error";
    requestId = "req_mock";
  }
  return {
    __esModule: true,
    default: jest.fn().mockImplementation(() => ({
      paymentIntents: {
        create: (...args: unknown[]) => mockCreate(...args),
        retrieve: (...args: unknown[]) => mockRetrieve(...args),
        cancel: (...args: unknown[]) => mockCancel(...args),
      },
      webhooks: { constructEvent: (...args: unknown[]) => mockConstructEvent(...args) },
    })),
    errors: { StripeError: MockStripeError },
  };
});

describe("Stripe payment service", () => {
  const originalEnvironment = {
    secret: process.env.STRIPE_SECRET_KEY,
    webhook: process.env.STRIPE_WEBHOOK_SECRET,
    publishable: process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.STRIPE_SECRET_KEY = "sk_test_safe_mock";
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_safe_mock";
    process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY = "pk_test_safe_mock";
  });

  afterAll(() => {
    if (originalEnvironment.secret === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = originalEnvironment.secret;
    if (originalEnvironment.webhook === undefined) delete process.env.STRIPE_WEBHOOK_SECRET;
    else process.env.STRIPE_WEBHOOK_SECRET = originalEnvironment.webhook;
    if (originalEnvironment.publishable === undefined) delete process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
    else process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY = originalEnvironment.publishable;
  });

  it("creates a server-priced BRL PaymentIntent with supported methods and stable idempotency key", async () => {
    mockCreate.mockResolvedValue({
      id: "pi_123",
      client_secret: "pi_123_secret_client_only",
      metadata: { paymentId: "local-1", userId: "user-1" },
    });

    await expect(createStripePaymentIntent({
      paymentId: "local-1",
      userId: "user-1",
      amountCents: 725,
    })).resolves.toEqual({
      providerId: "pi_123",
      clientSecret: "pi_123_secret_client_only",
    });
    expect(mockCreate).toHaveBeenCalledWith({
      amount: 725,
      currency: "brl",
      allowed_payment_method_types: ["card", "pix"],
      metadata: { paymentId: "local-1", userId: "user-1" },
      description: "Gamer Lucky - pagamento local-1",
    }, { idempotencyKey: "gamer-lucky-payment-local-1" });
  });

  it("does not create intents below Stripe's Pix minimum", async () => {
    await expect(createStripePaymentIntent({
      paymentId: "local-1",
      userId: "user-1",
      amountCents: 49,
    })).rejects.toThrow("Valor inválido");
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("expires automatic retries before Stripe can prune the idempotency key", () => {
    expect(isStripeCreationRetryExpired(new Date(Date.now() - 24 * 60 * 60 * 1000))).toBe(true);
    expect(isStripeCreationRetryExpired(new Date())).toBe(false);
  });

  it("verifies webhook signatures against the raw body and configured endpoint secret", async () => {
    const signedEvent = { id: "evt_1", type: "payment_intent.succeeded" };
    mockConstructEvent.mockReturnValue(signedEvent);
    await expect(verifyStripeWebhook('{"id":"evt_1"}', "t=1,v1=sig")).resolves.toBe(signedEvent);
    expect(mockConstructEvent).toHaveBeenCalledWith(
      '{"id":"evt_1"}',
      "t=1,v1=sig",
      "whsec_safe_mock",
    );
    await expect(verifyStripeWebhook("{}", null)).rejects.toThrow("STRIPE_WEBHOOK_NOT_CONFIGURED");
  });

  it("reports missing environment variable names without secret values", () => {
    delete process.env.STRIPE_WEBHOOK_SECRET;
    expect(getStripeReadiness()).toEqual({
      ready: false,
      missingEnvironmentVariables: ["STRIPE_WEBHOOK_SECRET"],
    });
  });

  it("matches the PaymentIntent to local owner, amount, currency, and payment reference", () => {
    const local = { id: "local-1", userId: "user-1", providerId: "pi_123", amountCents: 725 };
    const intent = {
      id: "pi_123",
      amount: 725,
      amountReceived: 725,
      currency: "brl",
      status: "succeeded" as const,
      clientSecret: null,
      paymentMethodTypes: ["card", "pix"],
      paymentId: "local-1",
      userId: "user-1",
      succeededAt: null,
    };
    expect(stripePaymentMatches(intent, local)).toBe(true);
    expect(stripePaymentMatches({ ...intent, amount: 724 }, local)).toBe(false);
    expect(stripePaymentMatches({ ...intent, userId: "other-user" }, local)).toBe(false);
  });
});
