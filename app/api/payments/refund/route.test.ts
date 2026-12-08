import { NextRequest } from "next/server";
import { POST } from "@/app/api/payments/refund/route";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { requestSyncPayRefund } from "@/lib/payments";

jest.mock("@/lib/auth", () => ({ requireUser: jest.fn() }));
jest.mock("@/lib/db", () => ({
  db: {
    payment: { findUnique: jest.fn(), updateMany: jest.fn() },
    raffle: { findUnique: jest.fn() },
    $transaction: jest.fn(),
  },
}));
jest.mock("@/lib/payments", () => ({
  requestSyncPayRefund: jest.fn(),
  SyncPayError: class SyncPayError extends Error {
    constructor(readonly operation: string, readonly statusCode: number | null, readonly code?: string) {
      super(`SYNCPAY_PROVIDER_ERROR_${statusCode}`);
    }
  },
}));

describe("POST /api/payments/refund", () => {
  const mockedDb = db as unknown as {
    payment: { findUnique: jest.Mock; updateMany: jest.Mock };
    raffle: { findUnique: jest.Mock };
    $transaction: jest.Mock;
  };
  const payment = {
    id: "payment-1",
    userId: "player-1",
    raffleId: "raffle-1",
    amountCents: 500,
    status: "PAID",
    provider: "SYNCPAY",
    providerId: "syncpay-transaction-1",
    providerRefundId: null,
    entries: [{ id: "entry-1", userId: "player-1", raffleId: "raffle-1", status: "PAID" }],
    entry: null,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(requireUser).mockResolvedValue({ id: "player-1" } as never);
    mockedDb.payment.findUnique.mockResolvedValue(payment);
    mockedDb.raffle.findUnique.mockResolvedValue({ status: "OPEN" });
    mockedDb.$transaction.mockImplementation(async (callback) => callback({
      raffle: { findUnique: jest.fn().mockResolvedValue({ status: "OPEN" }) },
      entry: { findMany: jest.fn().mockResolvedValue([{ id: "entry-1", raffleId: "raffle-1", status: "PAID", userId: "player-1" }]) },
      payment: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    }));
    mockedDb.payment.updateMany.mockResolvedValue({ count: 1 });
    jest.mocked(requestSyncPayRefund).mockResolvedValue({ code: "rfd_123abc", status: "requested" });
  });

  function request() {
    return POST(new NextRequest("https://example.test/api/payments/refund", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ paymentId: "payment-1" }),
    }));
  }

  it("requests a full-batch asynchronous refund and keeps the numbers protected", async () => {
    const response = await request();

    expect(response.status).toBe(202);
    expect(requestSyncPayRefund).toHaveBeenCalledWith("syncpay-transaction-1");
    expect(mockedDb.payment.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: { providerRefundId: "rfd_123abc" },
    }));
  });

  it("does not request a refund after the raffle is finalized", async () => {
    mockedDb.raffle.findUnique.mockResolvedValue({ status: "DRAWN" });

    const response = await request();

    expect(response.status).toBe(409);
    expect(requestSyncPayRefund).not.toHaveBeenCalled();
  });
});
