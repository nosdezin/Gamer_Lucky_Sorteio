import { POST } from "@/app/api/payments/pending/pay-all/route";
import { NextRequest } from "next/server";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  cancelStripePaymentIntent,
  createStripePaymentIntent,
  getStripePaymentIntent,
  isStripeConfigured,
  stripePaymentMatches,
} from "@/lib/payments";
import { expirePendingReservations } from "@/lib/reservations";

jest.mock("@/lib/auth", () => ({ requireUser: jest.fn() }));
jest.mock("@/lib/reservations", () => ({ expirePendingReservations: jest.fn() }));
jest.mock("@/lib/db", () => ({
  db: {
    entry: { findMany: jest.fn() },
    payment: { updateMany: jest.fn() },
    $transaction: jest.fn(),
  },
}));
jest.mock("@/lib/payments", () => ({
  STRIPE_PAYMENT_CREATING: "stripe:creating",
  StripePaymentError: class StripePaymentError extends Error {
    constructor(readonly operation: string, readonly statusCode: number | null) { super(`STRIPE_PROVIDER_ERROR_${statusCode}`); }
  },
  createStripePaymentIntent: jest.fn(),
  cancelStripePaymentIntent: jest.fn(),
  getStripePaymentIntent: jest.fn(),
  getStripeReadiness: jest.fn(() => ({ ready: true, missingEnvironmentVariables: [] })),
  isStripeConfigured: jest.fn(),
  isStripeCreationPending: jest.fn((id) => id === "stripe:creating"),
  stripePaymentMatches: jest.fn(),
}));

const firstPendingEntry = {
  id: "entry-1",
  number: 2,
  status: "PENDING" as const,
  paymentId: "old-payment-1",
  raffle: { id: "raffle-1", title: "Game One", priceCents: 300 },
  paymentBatch: { id: "old-payment-1", userId: "player-1", amountCents: 300, status: "PENDING", provider: null, providerId: null },
  payment: null,
};
const secondPendingEntry = {
  id: "entry-2",
  number: 9,
  status: "PENDING" as const,
  paymentId: "old-payment-2",
  raffle: { id: "raffle-1", title: "Game One", priceCents: 300 },
  paymentBatch: { id: "old-payment-2", userId: "player-1", amountCents: 450, status: "PENDING", provider: null, providerId: null },
  payment: null,
};

describe("POST /api/payments/pending/pay-all", () => {
  const request = () => new NextRequest("https://example.test/api/payments/pending/pay-all", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ raffleId: "raffle-1" }),
  });
  const entryModel = db.entry as unknown as { findMany: jest.Mock };
  const paymentModel = db.payment as unknown as { updateMany: jest.Mock };
  const transactionModel = db as unknown as { $transaction: jest.Mock };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(requireUser).mockResolvedValue({ id: "player-1", email: "player@example.com" } as never);
    jest.mocked(expirePendingReservations).mockResolvedValue({ releasedEntries: 0, refundPending: 0, blockedPayments: 0 });
    jest.mocked(isStripeConfigured).mockReturnValue(true);
    jest.mocked(stripePaymentMatches).mockReturnValue(true);
    entryModel.findMany.mockResolvedValue([firstPendingEntry, secondPendingEntry]);
    jest.mocked(createStripePaymentIntent).mockResolvedValue({
      providerId: "pi_combined",
      clientSecret: "pi_combined_secret",
    });
  });

  it("consolidates pending entries for one raffle using the server-calculated total", async () => {
    const tx = {
      entry: {
        findMany: jest.fn().mockResolvedValue([firstPendingEntry, secondPendingEntry]),
        updateMany: jest.fn().mockResolvedValue({ count: 2 }),
      },
      payment: {
        create: jest.fn().mockResolvedValue({ id: "combined-payment" }),
        updateMany: jest.fn().mockResolvedValue({ count: 2 }),
      },
    };
    transactionModel.$transaction.mockImplementation(async (callback) => callback(tx));
    paymentModel.updateMany.mockResolvedValue({ count: 1 });

    const response = await POST(request());
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(expirePendingReservations).toHaveBeenCalledWith(expect.any(Date), {
      userId: "player-1",
      raffleId: "raffle-1",
    });
    expect(body.paymentId).toBe("combined-payment");
    expect(tx.payment.create).toHaveBeenCalledWith({
      data: { amountCents: 600, userId: "player-1", raffleId: "raffle-1", provider: "STRIPE", providerId: "stripe:creating" },
    });
    expect(tx.entry.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: { in: ["entry-1", "entry-2"] }, status: "PENDING" }),
      data: { paymentId: "combined-payment" },
    }));
    expect(createStripePaymentIntent).toHaveBeenCalledWith({
      paymentId: "combined-payment", userId: "player-1", amountCents: 600,
    });
    expect(paymentModel.updateMany).toHaveBeenCalledWith({
      where: {
        id: "combined-payment",
        status: "PENDING",
        provider: "STRIPE",
        providerId: "stripe:creating",
      },
      data: { providerId: "pi_combined" },
    });
  });

  it("cancels multiple Stripe intents from the same raffle before consolidating them", async () => {
    const activeEntries = [
      {
        ...firstPendingEntry,
        paymentBatch: { ...firstPendingEntry.paymentBatch, provider: "STRIPE", providerId: "pi_old_1" },
      },
      {
        ...secondPendingEntry,
        paymentBatch: { ...secondPendingEntry.paymentBatch, provider: "STRIPE", providerId: "pi_old_2" },
      },
    ];
    const releasedEntries = activeEntries.map((entry) => ({
      ...entry,
      paymentBatch: { ...entry.paymentBatch, status: "FAILED" },
    }));
    entryModel.findMany
      .mockResolvedValueOnce(activeEntries)
      .mockResolvedValueOnce(releasedEntries);
    jest.mocked(getStripePaymentIntent).mockImplementation(async (id) => ({
      id,
      amount: 300,
      amountReceived: 0,
      currency: "brl",
      status: "requires_payment_method",
      clientSecret: `${id}_secret`,
      paymentMethodTypes: ["card", "pix"],
      paymentId: id === "pi_old_1" ? "old-payment-1" : "old-payment-2",
      userId: "player-1",
      succeededAt: null,
    }));
    jest.mocked(cancelStripePaymentIntent).mockImplementation(async (id) => ({
      id,
      amount: 300,
      amountReceived: 0,
      currency: "brl",
      status: "canceled",
      clientSecret: null,
      paymentMethodTypes: ["card", "pix"],
      paymentId: id === "pi_old_1" ? "old-payment-1" : "old-payment-2",
      userId: "player-1",
      succeededAt: null,
    }));
    const tx = {
      entry: {
        findMany: jest.fn().mockResolvedValue(releasedEntries),
        updateMany: jest.fn().mockResolvedValue({ count: 2 }),
      },
      payment: {
        create: jest.fn().mockResolvedValue({ id: "combined-payment" }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    transactionModel.$transaction.mockImplementation(async (callback) => callback(tx));
    paymentModel.updateMany.mockResolvedValue({ count: 1 });

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(getStripePaymentIntent).toHaveBeenCalledTimes(2);
    expect(cancelStripePaymentIntent).toHaveBeenCalledTimes(2);
    expect(createStripePaymentIntent).toHaveBeenCalledWith({
      paymentId: "combined-payment", userId: "player-1", amountCents: 600,
    });
  });

  it("reuses a matching Stripe intent without settling it while awaiting the webhook", async () => {
    entryModel.findMany.mockResolvedValue([{
      ...firstPendingEntry,
      paymentBatch: { ...firstPendingEntry.paymentBatch, provider: "STRIPE", providerId: "pi_paid" },
    }]);
    jest.mocked(getStripePaymentIntent).mockResolvedValue({
      id: "pi_paid",
      amount: 300,
      amountReceived: 300,
      currency: "brl",
      status: "succeeded",
      clientSecret: null,
      paymentMethodTypes: ["card", "pix"],
      paymentId: "old-payment-1",
      userId: "player-1",
      succeededAt: new Date(),
    });

    const response = await POST(request());
    await expect(response.json()).resolves.toEqual({ paymentId: "old-payment-1", reused: true });
    expect(response.status).toBe(200);
    expect(getStripePaymentIntent).not.toHaveBeenCalled();
    expect(cancelStripePaymentIntent).not.toHaveBeenCalled();
    expect(createStripePaymentIntent).not.toHaveBeenCalled();
    expect(transactionModel.$transaction).not.toHaveBeenCalled();
  });

  it("reuses one existing Stripe PaymentIntent instead of creating a duplicate", async () => {
    entryModel.findMany.mockResolvedValue([{
      ...firstPendingEntry,
      paymentBatch: {
        ...firstPendingEntry.paymentBatch,
        provider: "STRIPE",
        amountCents: 300,
        providerId: "pi_existing",
      },
    }]);

    const response = await POST(request());
    await expect(response.json()).resolves.toEqual({ paymentId: "old-payment-1", reused: true });
    expect(response.status).toBe(200);
    expect(transactionModel.$transaction).not.toHaveBeenCalled();
    expect(createStripePaymentIntent).not.toHaveBeenCalled();
  });

  it("does not replace a legacy external payment", async () => {
    entryModel.findMany.mockResolvedValue([{
      ...firstPendingEntry,
      paymentBatch: {
        ...firstPendingEntry.paymentBatch,
        provider: "LEGACY",
        providerId: "old-provider-id",
      },
    }]);

    const response = await POST(request());
    expect(response.status).toBe(409);
    expect(createStripePaymentIntent).not.toHaveBeenCalled();
    expect(transactionModel.$transaction).not.toHaveBeenCalled();
  });

  it("blocks an ambiguous in-flight intent instead of creating a new charge", async () => {
    entryModel.findMany.mockResolvedValue([{
      ...firstPendingEntry,
      paymentBatch: {
        ...firstPendingEntry.paymentBatch,
        provider: "STRIPE",
        providerId: "stripe:creating",
      },
    }]);

    const response = await POST(request());
    expect(response.status).toBe(409);
    expect(createStripePaymentIntent).not.toHaveBeenCalled();
  });

  it("does not create an intent if concurrent changes prevent reserving every entry", async () => {
    const tx = {
      entry: {
        findMany: jest.fn().mockResolvedValue([firstPendingEntry, secondPendingEntry]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      payment: {
        create: jest.fn().mockResolvedValue({ id: "combined-payment" }),
        updateMany: jest.fn(),
      },
    };
    transactionModel.$transaction.mockImplementation(async (callback) => callback(tx));
    const response = await POST(request());
    const body = await response.json();
    expect(response.status).toBe(409);
    expect(body.error).toContain("mudaram");
    expect(createStripePaymentIntent).not.toHaveBeenCalled();
  });
});
