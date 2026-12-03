import { NextRequest } from "next/server";
import { POST } from "@/app/api/payments/[id]/retry/route";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  createStripePaymentIntent,
  getStripeReadiness,
  isStripeCreationRetryExpired,
  isStripeConfigured,
} from "@/lib/payments";

jest.mock("@/lib/auth", () => ({ requireUser: jest.fn() }));
jest.mock("@/lib/db", () => ({
  db: { payment: { findUnique: jest.fn(), updateMany: jest.fn() } },
}));
jest.mock("@/lib/payments", () => ({
  STRIPE_PAYMENT_CREATING: "stripe:creating",
  StripePaymentError: class StripePaymentError extends Error {
    constructor(readonly operation: string, readonly statusCode: number | null) { super(`STRIPE_PROVIDER_ERROR_${statusCode}`); }
  },
  createStripePaymentIntent: jest.fn(),
  getStripeReadiness: jest.fn(),
  isStripeConfigured: jest.fn(),
  isStripeCreationRetryExpired: jest.fn(() => false),
}));

describe("POST /api/payments/[id]/retry", () => {
  const mockedPayment = db.payment as unknown as { findUnique: jest.Mock; updateMany: jest.Mock };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(requireUser).mockResolvedValue({ id: "player-1" } as never);
    jest.mocked(isStripeConfigured).mockReturnValue(true);
    jest.mocked(getStripeReadiness).mockReturnValue({ ready: true, missingEnvironmentVariables: [] });
    mockedPayment.findUnique.mockResolvedValue({
      id: "payment-1",
      userId: "player-1",
      amountCents: 500,
      status: "PENDING",
      provider: null,
      providerId: null,
      entries: [{ userId: "player-1" }],
      entry: null,
    });
    mockedPayment.updateMany.mockResolvedValue({ count: 1 });
    jest.mocked(createStripePaymentIntent).mockResolvedValue({
      providerId: "pi_123",
      clientSecret: "pi_123_secret_client",
    });
  });

  it("claims a local pending payment before creating and saving the Stripe PaymentIntent", async () => {
    const response = await POST(
      new NextRequest("https://example.test/api/payments/payment-1/retry", { method: "POST" }),
      { params: Promise.resolve({ id: "payment-1" }) },
    );

    expect(response.status).toBe(200);
    expect(createStripePaymentIntent).toHaveBeenCalledWith({
      paymentId: "payment-1", userId: "player-1", amountCents: 500,
    });
    expect(mockedPayment.updateMany).toHaveBeenNthCalledWith(1, {
      where: { id: "payment-1", status: "PENDING", providerId: null },
      data: { provider: "STRIPE", providerId: "stripe:creating", userId: "player-1" },
    });
    expect(mockedPayment.updateMany).toHaveBeenNthCalledWith(2, {
      where: {
        id: "payment-1",
        status: "PENDING",
        provider: "STRIPE",
        providerId: "stripe:creating",
      },
      data: { providerId: "pi_123", userId: "player-1" },
    });
  });

  it("reuses an existing Stripe PaymentIntent without creating another", async () => {
    mockedPayment.findUnique.mockResolvedValue({
      id: "payment-1",
      status: "PENDING",
      provider: "STRIPE",
      providerId: "pi_existing",
      entries: [{ userId: "player-1" }],
      entry: null,
    });

    const response = await POST(
      new NextRequest("https://example.test/api/payments/payment-1/retry", { method: "POST" }),
      { params: Promise.resolve({ id: "payment-1" }) },
    );
    await expect(response.json()).resolves.toEqual({ paymentId: "payment-1", reused: true });
    expect(createStripePaymentIntent).not.toHaveBeenCalled();
  });

  it("retries an ambiguous create using the same stable PaymentIntent idempotency key", async () => {
    mockedPayment.findUnique.mockResolvedValue({
      id: "payment-1",
      userId: "player-1",
      amountCents: 500,
      status: "PENDING",
      provider: "STRIPE",
      providerId: "stripe:creating",
      entries: [{ userId: "player-1" }],
      entry: null,
    });

    const response = await POST(
      new NextRequest("https://example.test/api/payments/payment-1/retry", { method: "POST" }),
      { params: Promise.resolve({ id: "payment-1" }) },
    );
    expect(response.status).toBe(200);
    expect(createStripePaymentIntent).toHaveBeenCalledWith({
      paymentId: "payment-1", userId: "player-1", amountCents: 500,
    });
  });

  it("does not retry after Stripe's idempotency retention window", async () => {
    mockedPayment.findUnique.mockResolvedValue({
      id: "payment-1",
      userId: "player-1",
      amountCents: 500,
      status: "PENDING",
      provider: "STRIPE",
      providerId: "stripe:creating",
      updatedAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
      entries: [{ userId: "player-1" }],
      entry: null,
    });
    jest.mocked(isStripeCreationRetryExpired).mockReturnValue(true);

    const response = await POST(
      new NextRequest("https://example.test/api/payments/payment-1/retry", { method: "POST" }),
      { params: Promise.resolve({ id: "payment-1" }) },
    );

    expect(response.status).toBe(409);
    expect(createStripePaymentIntent).not.toHaveBeenCalled();
  });

  it("does not create an intent for a payment owned by another user", async () => {
    mockedPayment.findUnique.mockResolvedValue({
      id: "payment-1",
      status: "PENDING",
      entries: [{ userId: "another-user" }],
      entry: null,
    });

    const response = await POST(
      new NextRequest("https://example.test/api/payments/payment-1/retry", { method: "POST" }),
      { params: Promise.resolve({ id: "payment-1" }) },
    );
    expect(response.status).toBe(404);
    expect(createStripePaymentIntent).not.toHaveBeenCalled();
  });

  it("does not replace a payment from an older provider", async () => {
    mockedPayment.findUnique.mockResolvedValue({
      id: "payment-1",
      userId: "player-1",
      status: "PENDING",
      provider: "LEGACY",
      providerId: "old-provider-id",
      entries: [{ userId: "player-1" }],
      entry: null,
    });
    const response = await POST(
      new NextRequest("https://example.test/api/payments/payment-1/retry", { method: "POST" }),
      { params: Promise.resolve({ id: "payment-1" }) },
    );
    expect(response.status).toBe(409);
    expect(createStripePaymentIntent).not.toHaveBeenCalled();
  });
});
