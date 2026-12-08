import { NextRequest } from "next/server";
import { POST } from "@/app/api/payments/pending/cancel-all/route";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";

jest.mock("@/lib/auth", () => ({ requireUser: jest.fn() }));
jest.mock("@/lib/db", () => ({
  db: {
    entry: { findMany: jest.fn() },
    $transaction: jest.fn(),
  },
}));

describe("POST /api/payments/pending/cancel-all", () => {
  const entryModel = db.entry as unknown as { findMany: jest.Mock };
  const transactionModel = db as unknown as { $transaction: jest.Mock };
  const request = () => new NextRequest("https://example.test/api/payments/pending/cancel-all", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ raffleId: "raffle-1" }),
  });

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(requireUser).mockResolvedValue({ id: "player-1" } as never);
  });

  it("keeps numbers reserved when an active Pix cannot be canceled", async () => {
    entryModel.findMany.mockResolvedValue([{
      id: "entry-1",
      status: "PENDING",
      paymentBatch: {
        id: "payment-1",
        status: "PENDING",
        provider: "SYNCPAY",
        providerId: "syncpay-transaction-1",
        entryId: null,
      },
      payment: null,
    }]);
    transactionModel.$transaction.mockImplementation(async (callback) => callback({
      payment: { findUnique: jest.fn(), updateMany: jest.fn() },
      entry: { deleteMany: jest.fn() },
    }));

    const response = await POST(request());
    const body = await response.json();

    expect(response.status).toBe(409);
    expect(body.cancelledEntries).toBe(0);
    expect(body.blockedPayments).toBe(1);
  });

  it("releases a pending reservation with no external charge", async () => {
    entryModel.findMany.mockResolvedValue([{
      id: "entry-1",
      status: "PENDING",
      paymentBatch: null,
      payment: null,
    }]);
    const deleteMany = jest.fn().mockResolvedValue({ count: 1 });
    transactionModel.$transaction.mockImplementation(async (callback) => callback({
      payment: { findUnique: jest.fn(), updateMany: jest.fn() },
      entry: { deleteMany },
    }));

    const response = await POST(request());
    await expect(response.json()).resolves.toEqual({ ok: true, cancelledEntries: 1 });
    expect(response.status).toBe(200);
    expect(deleteMany).toHaveBeenCalled();
  });
});
