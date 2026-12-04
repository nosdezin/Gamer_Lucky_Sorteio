import { NextRequest } from "next/server";
import { GET } from "@/app/api/payments/[id]/status/route";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { getStripePaymentIntent, stripePaymentMatches } from "@/lib/payments";

jest.mock("@/lib/auth", () => ({ requireUser: jest.fn() }));
jest.mock("@/lib/db", () => ({ db: { payment: { findUnique: jest.fn() } } }));
jest.mock("@/lib/payments", () => ({
  getStripePaymentIntent: jest.fn(),
  isStripeCreationPending: jest.fn((id) => id === "stripe:creating"),
  stripePaymentMatches: jest.fn(),
}));

describe("GET /api/payments/[id]/status", () => {
  const paymentModel = db.payment as unknown as { findUnique: jest.Mock };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(requireUser).mockResolvedValue({ id: "player-1" } as never);
  });

  it("returns local PAID status only to the owner", async () => {
    paymentModel.findUnique.mockResolvedValue({
      status: "PAID",
      userId: "player-1",
      entries: [{ id: "entry-1", userId: "player-1" }],
      entry: null,
    });
    const response = await GET(
      new NextRequest("https://example.test/api/payments/payment-1/status"),
      { params: Promise.resolve({ id: "payment-1" }) },
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ status: "PAID" });
    expect(getStripePaymentIntent).not.toHaveBeenCalled();
  });

  it("does not reveal a payment status to another user", async () => {
    paymentModel.findUnique.mockResolvedValue({
      status: "PAID",
      userId: "player-1",
      entries: [{ id: "entry-1", userId: "someone-else" }],
      entry: null,
    });
    const response = await GET(
      new NextRequest("https://example.test/api/payments/payment-1/status"),
      { params: Promise.resolve({ id: "payment-1" }) },
    );
    expect(response.status).toBe(404);
  });

  it("never marks paid from a client status poll, even when Stripe retrieval reports success", async () => {
    paymentModel.findUnique.mockResolvedValue({
      id: "payment-1",
      userId: "player-1",
      amountCents: 500,
      status: "PENDING",
      provider: "STRIPE",
      providerId: "pi_123",
      entries: [{ id: "entry-1", userId: "player-1" }],
      entry: null,
    });
    jest.mocked(getStripePaymentIntent).mockResolvedValue({
      id: "pi_123",
      amount: 500,
      amountReceived: 500,
      currency: "brl",
      status: "succeeded",
      clientSecret: "pi_123_secret_client",
      paymentMethodTypes: ["card", "pix"],
      paymentId: "payment-1",
      userId: "player-1",
      succeededAt: new Date(),
    });
    jest.mocked(stripePaymentMatches).mockReturnValue(true);

    const response = await GET(
      new NextRequest("https://example.test/api/payments/payment-1/status"),
      { params: Promise.resolve({ id: "payment-1" }) },
    );
    await expect(response.json()).resolves.toEqual({ status: "PENDING" });
    expect(paymentModel.findUnique).toHaveBeenCalledTimes(1);
  });

  it("reports methods eligible on Stripe's intent so the checkout can explain missing Pix", async () => {
    paymentModel.findUnique.mockResolvedValue({
      id: "payment-1",
      userId: "player-1",
      amountCents: 500,
      status: "PENDING",
      provider: "STRIPE",
      providerId: "pi_123",
      entries: [{ id: "entry-1", userId: "player-1" }],
      entry: null,
    });
    jest.mocked(getStripePaymentIntent).mockResolvedValue({
      id: "pi_123",
      amount: 500,
      amountReceived: 0,
      currency: "brl",
      status: "requires_payment_method",
      clientSecret: "pi_123_secret_client",
      paymentMethodTypes: ["card"],
      paymentId: "payment-1",
      userId: "player-1",
      succeededAt: null,
    });
    jest.mocked(stripePaymentMatches).mockReturnValue(true);

    const response = await GET(
      new NextRequest("https://example.test/api/payments/payment-1/status"),
      { params: Promise.resolve({ id: "payment-1" }) },
    );
    await expect(response.json()).resolves.toEqual({
      status: "PENDING",
      paymentMethodTypes: ["card"],
      clientSecret: "pi_123_secret_client",
    });
  });
});
