import { NextRequest } from "next/server";
import { POST } from "@/app/api/payments/refund/route";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { getStripePaymentIntent, refundStripePaymentIntent, stripePaymentMatches } from "@/lib/payments";

jest.mock("@/lib/auth", () => ({ requireUser: jest.fn() }));
jest.mock("@/lib/db", () => ({
  db: {
    payment: { findUnique: jest.fn(), updateMany: jest.fn() },
    raffle: { findUnique: jest.fn() },
    $transaction: jest.fn(),
  },
}));
jest.mock("@/lib/payments", () => ({
  StripePaymentError: class StripePaymentError extends Error {
    constructor(readonly operation: string, readonly statusCode: number | null) { super("provider error"); }
  },
  getStripePaymentIntent: jest.fn(),
  refundStripePaymentIntent: jest.fn(),
  stripePaymentMatches: jest.fn(),
}));

const mockedDb = db as unknown as {
  payment: { findUnique: jest.Mock };
  raffle: { findUnique: jest.Mock };
  $transaction: jest.Mock;
};

const payment = {
  id: "payment-1",
  userId: "player-1",
  raffleId: "raffle-1",
  entryId: null,
  amountCents: 500,
  status: "PAID",
  provider: "STRIPE",
  providerId: "pi_123",
  entries: [
    { id: "entry-1", userId: "player-1", raffleId: "raffle-1", status: "PAID" },
    { id: "entry-2", userId: "player-1", raffleId: "raffle-1", status: "PAID" },
  ],
  entry: null,
};

function request() {
  return new NextRequest("https://gamerlucky.example/api/payments/refund", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ paymentId: "payment-1" }),
  });
}

describe("POST /api/payments/refund", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(requireUser).mockResolvedValue({ id: "player-1", role: "USER" } as never);
    mockedDb.payment.findUnique.mockResolvedValue(payment);
    mockedDb.raffle.findUnique.mockResolvedValue({ status: "OPEN" });
    jest.mocked(getStripePaymentIntent).mockResolvedValue({
      id: "pi_123", amount: 500, amountReceived: 500, currency: "brl", status: "succeeded",
      clientSecret: null, paymentId: "payment-1", userId: "player-1", succeededAt: new Date(),
    } as never);
    jest.mocked(stripePaymentMatches).mockReturnValue(true);
    jest.mocked(refundStripePaymentIntent).mockResolvedValue({ id: "re_123", status: "succeeded" });
  });

  it("only starts the full-batch refund while its raffle is open and releases after Stripe confirms", async () => {
    const firstTransaction = {
      raffle: { findUnique: jest.fn().mockResolvedValue({ status: "OPEN" }) },
      entry: { findMany: jest.fn().mockResolvedValue(payment.entries) },
      payment: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    const secondTransaction = {
      raffle: { findUnique: jest.fn().mockResolvedValue({ status: "OPEN" }) },
      payment: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      entry: { deleteMany: jest.fn().mockResolvedValue({ count: 2 }) },
    };
    mockedDb.$transaction
      .mockImplementationOnce(async (callback) => callback(firstTransaction))
      .mockImplementationOnce(async (callback) => callback(secondTransaction));

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "REFUNDED" });
    expect(refundStripePaymentIntent).toHaveBeenCalledWith("pi_123", "payment-1");
    expect(secondTransaction.entry.deleteMany).toHaveBeenCalledWith({
      where: { paymentId: "payment-1", raffleId: "raffle-1", status: "PAID" },
    });
  });

  it("rejects refunds after the raffle is finalized without calling Stripe", async () => {
    mockedDb.raffle.findUnique.mockResolvedValue({ status: "DRAWN" });

    const response = await POST(request());

    expect(response.status).toBe(409);
    expect(refundStripePaymentIntent).not.toHaveBeenCalled();
    expect(mockedDb.$transaction).not.toHaveBeenCalled();
  });

  it("rejects another user's payment without exposing its details", async () => {
    jest.mocked(requireUser).mockResolvedValue({ id: "other-user", role: "USER" } as never);

    const response = await POST(request());

    expect(response.status).toBe(404);
    expect(getStripePaymentIntent).not.toHaveBeenCalled();
  });

  it("keeps numbers protected when Stripe reports a pending refund", async () => {
    const firstTransaction = {
      raffle: { findUnique: jest.fn().mockResolvedValue({ status: "OPEN" }) },
      entry: { findMany: jest.fn().mockResolvedValue(payment.entries) },
      payment: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    mockedDb.$transaction.mockImplementation(async (callback) => callback(firstTransaction));
    jest.mocked(refundStripePaymentIntent).mockResolvedValue({ id: "re_123", status: "pending" });

    const response = await POST(request());

    expect(response.status).toBe(202);
    expect(firstTransaction.payment.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: { status: "REFUND_PENDING" },
    }));
    expect(firstTransaction.entry.findMany).toHaveBeenCalled();
  });
});
