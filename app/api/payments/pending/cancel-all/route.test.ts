import { POST } from "@/app/api/payments/pending/cancel-all/route";
import { NextRequest } from "next/server";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  cancelStripePaymentIntent,
  getStripePaymentIntent,
  stripePaymentMatches,
} from "@/lib/payments";

jest.mock("@/lib/auth", () => ({ requireUser: jest.fn() }));
jest.mock("@/lib/db", () => ({
  db: {
    entry: { findMany: jest.fn() },
    payment: { findUnique: jest.fn() },
    $transaction: jest.fn(),
  },
}));
jest.mock("@/lib/payments", () => ({
  cancelStripePaymentIntent: jest.fn(),
  getStripePaymentIntent: jest.fn(),
  isStripeCreationPending: jest.fn((id) => id === "stripe:creating"),
  stripePaymentMatches: jest.fn(),
}));

describe("POST /api/payments/pending/cancel-all", () => {
  const request = () => new NextRequest("https://example.test/api/payments/pending/cancel-all", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ raffleId: "raffle-1" }),
  });
  const entryModel = db.entry as unknown as { findMany: jest.Mock };
  const transactionModel = db as unknown as { $transaction: jest.Mock };
  const stripeIntent = {
    id: "pi_123",
    amount: 500,
    amountReceived: 0,
    currency: "brl",
    status: "requires_payment_method",
    clientSecret: "pi_123_secret_client",
    paymentId: "payment-1",
    userId: "player-1",
  };
  const entry = {
    id: "entry-1",
    userId: "player-1",
    status: "PENDING",
    paymentId: "payment-1",
    paymentBatch: {
      id: "payment-1",
      userId: "player-1",
      amountCents: 500,
      status: "PENDING",
      provider: "STRIPE",
      providerId: "pi_123",
      entryId: null,
    },
    payment: null,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(requireUser).mockResolvedValue({ id: "player-1" } as never);
    jest.mocked(stripePaymentMatches).mockReturnValue(true);
    entryModel.findMany.mockResolvedValue([entry]);
    jest.mocked(getStripePaymentIntent).mockResolvedValue(stripeIntent as never);
    jest.mocked(cancelStripePaymentIntent).mockResolvedValue({
      ...stripeIntent,
      status: "canceled",
      clientSecret: null,
    } as never);
  });

  it("cancels the remote Stripe intent before releasing its pending entries", async () => {
    const tx = {
      payment: { updateMany: jest.fn().mockResolvedValue({ count: 1 }), findUnique: jest.fn() },
      entry: { deleteMany: jest.fn().mockResolvedValue({ count: 1 }), updateMany: jest.fn() },
    };
    transactionModel.$transaction.mockImplementation(async (callback) => callback(tx));

    const response = await POST(request());
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({ ok: true, cancelledEntries: 1 });
    expect(getStripePaymentIntent).toHaveBeenCalledWith("pi_123");
    expect(cancelStripePaymentIntent).toHaveBeenCalledWith("pi_123");
    expect(tx.payment.updateMany).toHaveBeenCalledWith({
      where: { id: "payment-1", provider: "STRIPE", providerId: "pi_123", status: "PENDING" },
      data: { status: "FAILED", entryId: null },
    });
    expect(tx.entry.deleteMany).toHaveBeenCalledWith({
      where: {
        userId: "player-1",
        status: "PENDING",
        OR: [{ paymentId: "payment-1" }],
      },
    });
  });

  it("does not settle a succeeded intent from a cancel request and keeps entries pending for webhook reconciliation", async () => {
    jest.mocked(getStripePaymentIntent).mockResolvedValue({
      ...stripeIntent, status: "succeeded", amountReceived: 500,
    } as never);
    const tx = {
      payment: { updateMany: jest.fn().mockResolvedValue({ count: 1 }), findUnique: jest.fn() },
      entry: { deleteMany: jest.fn(), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    transactionModel.$transaction.mockImplementation(async (callback) => callback(tx));

    const response = await POST(request());
    const body = await response.json();

    expect(response.status).toBe(409);
    expect(body.blockedPayments).toBe(1);
    expect(cancelStripePaymentIntent).not.toHaveBeenCalled();
    expect(tx.entry.deleteMany).not.toHaveBeenCalled();
    expect(tx.payment.updateMany).not.toHaveBeenCalled();
    expect(tx.entry.updateMany).not.toHaveBeenCalled();
  });

  it("keeps reservations if Stripe cancellation fails", async () => {
    jest.mocked(cancelStripePaymentIntent).mockRejectedValue(new Error("provider unavailable"));
    transactionModel.$transaction.mockImplementation(async (callback) => callback({
      payment: { updateMany: jest.fn(), findUnique: jest.fn() },
      entry: { deleteMany: jest.fn(), updateMany: jest.fn() },
    }));

    const response = await POST(request());
    const body = await response.json();

    expect(response.status).toBe(409);
    expect(body.blockedPayments).toBe(1);
    expect(body.cancelledEntries).toBe(0);
  });

  it("does not call Stripe to cancel legacy provider payments", async () => {
    entryModel.findMany.mockResolvedValue([{
      ...entry,
      paymentBatch: { ...entry.paymentBatch, provider: "LEGACY", providerId: "old-payment" },
    }]);
    transactionModel.$transaction.mockImplementation(async (callback) => callback({
      payment: { updateMany: jest.fn(), findUnique: jest.fn() },
      entry: { deleteMany: jest.fn(), updateMany: jest.fn() },
    }));
    const response = await POST(request());
    expect(response.status).toBe(409);
    expect(getStripePaymentIntent).not.toHaveBeenCalled();
    expect(cancelStripePaymentIntent).not.toHaveBeenCalled();
  });
});
