import { db } from "@/lib/db";
import { expirePendingReservations } from "@/lib/reservations";

jest.mock("@/lib/db", () => ({
  db: {
    entry: { findMany: jest.fn(), updateMany: jest.fn() },
    payment: { updateMany: jest.fn() },
    $transaction: jest.fn(),
  },
}));

describe("expired raffle reservations", () => {
  const mockedDb = db as unknown as {
    entry: { findMany: jest.Mock; updateMany: jest.Mock };
    payment: { updateMany: jest.Mock };
    $transaction: jest.Mock;
  };
  const payment = {
    id: "payment-1",
    status: "PENDING",
    provider: "SYNCPAY",
    providerId: "syncpay-transaction-1",
    expiredAt: null,
  };
  const expiredEntry = {
    id: "entry-1",
    raffleId: "raffle-1",
    paymentId: "payment-1",
    userId: "player-1",
    status: "PENDING",
    createdAt: new Date("2026-01-02T02:00:00.000Z"),
    expiresAt: new Date("2026-01-03T12:00:00.000Z"),
    raffle: { endsAt: null },
    paymentBatch: payment,
    payment: null,
  };
  const now = new Date("2026-01-04T00:00:00.000Z");

  beforeEach(() => {
    jest.clearAllMocks();
    mockedDb.entry.findMany
      .mockResolvedValueOnce([expiredEntry])
      .mockResolvedValueOnce([expiredEntry])
      .mockResolvedValueOnce([{ id: "entry-1", expiresAt: expiredEntry.expiresAt, raffleId: "raffle-1", userId: "player-1" }]);
    mockedDb.entry.updateMany.mockResolvedValue({ count: 1 });
  });

  it("keeps reservations while a SyncPay Pix can still be paid", async () => {
    await expect(expirePendingReservations(now)).resolves.toEqual({
      releasedEntries: 0,
      refundPending: 0,
      blockedPayments: 1,
    });

    expect(mockedDb.$transaction).not.toHaveBeenCalled();
    expect(mockedDb.payment.updateMany).not.toHaveBeenCalled();
  });

  it("releases an expired local reservation when no provider charge was created", async () => {
    const localPayment = { ...payment, providerId: null };
    mockedDb.entry.findMany
      .mockReset()
      .mockResolvedValueOnce([{ ...expiredEntry, paymentBatch: localPayment }])
      .mockResolvedValueOnce([{ ...expiredEntry, paymentBatch: localPayment }])
      .mockResolvedValueOnce([{ id: "entry-1", expiresAt: expiredEntry.expiresAt, raffleId: "raffle-1", userId: "player-1" }]);
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const deleteMany = jest.fn().mockResolvedValue({ count: 1 });
    mockedDb.$transaction.mockImplementation(async (callback) => callback({
      payment: { updateMany },
      entry: { deleteMany },
    }));

    await expect(expirePendingReservations(now)).resolves.toEqual({
      releasedEntries: 1,
      refundPending: 0,
      blockedPayments: 0,
    });
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: { status: "FAILED", expiredAt: now },
    }));
    expect(deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["entry-1"] }, status: "PENDING" } });
  });
});
