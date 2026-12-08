import { POST } from "@/app/api/payments/pending/pay-all/route";
import { NextRequest } from "next/server";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  createSyncPayPixCharge,
  getSyncPayReadiness,
  isSyncPayConfigured,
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
  SYNCPAY_PAYMENT_CREATING: "syncpay:creating",
  SyncPayError: class SyncPayError extends Error {
    constructor(readonly operation: string, readonly statusCode: number | null) { super(`SYNCPAY_PROVIDER_ERROR_${statusCode}`); }
  },
  createSyncPayPixCharge: jest.fn(),
  getSyncPayReadiness: jest.fn(() => ({ ready: true, missingEnvironmentVariables: [] })),
  isSyncPayConfigured: jest.fn(),
}));

const pendingEntries = [
  {
    id: "entry-1",
    status: "PENDING" as const,
    raffle: { id: "raffle-1", title: "Game One", priceCents: 300 },
    paymentBatch: { id: "old-payment-1", userId: "player-1", amountCents: 300, status: "FAILED", provider: "LEGACY", providerId: null, pixCode: null },
    payment: null,
  },
  {
    id: "entry-2",
    status: "PENDING" as const,
    raffle: { id: "raffle-1", title: "Game One", priceCents: 300 },
    paymentBatch: { id: "old-payment-2", userId: "player-1", amountCents: 300, status: "FAILED", provider: "LEGACY", providerId: null, pixCode: null },
    payment: null,
  },
];

describe("POST /api/payments/pending/pay-all", () => {
  const entryModel = db.entry as unknown as { findMany: jest.Mock };
  const paymentModel = db.payment as unknown as { updateMany: jest.Mock };
  const transactionModel = db as unknown as { $transaction: jest.Mock };
  const user = { id: "player-1", name: "Player One", email: "player@example.com" };
  const request = () => new NextRequest("https://example.test/api/payments/pending/pay-all", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ raffleId: "raffle-1" }),
  });

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(requireUser).mockResolvedValue(user as never);
    jest.mocked(expirePendingReservations).mockResolvedValue({ releasedEntries: 0, refundPending: 0, blockedPayments: 0 });
    jest.mocked(isSyncPayConfigured).mockReturnValue(true);
    jest.mocked(getSyncPayReadiness).mockReturnValue({ ready: true, missingEnvironmentVariables: [] });
    entryModel.findMany.mockResolvedValue(pendingEntries);
    paymentModel.updateMany.mockResolvedValue({ count: 1 });
    jest.mocked(createSyncPayPixCharge).mockResolvedValue({
      providerId: "syncpay-transaction-1",
      pixCode: "000201pix-code",
    });
  });

  it("consolidates pending entries into one SyncPay Pix charge", async () => {
    const tx = {
      entry: {
        findMany: jest.fn().mockResolvedValue(pendingEntries),
        updateMany: jest.fn().mockResolvedValue({ count: 2 }),
      },
      payment: {
        create: jest.fn().mockResolvedValue({ id: "combined-payment" }),
        updateMany: jest.fn().mockResolvedValue({ count: 2 }),
      },
    };
    transactionModel.$transaction.mockImplementation(async (callback) => callback(tx));

    const response = await POST(request());
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.paymentId).toBe("combined-payment");
    expect(tx.payment.create).toHaveBeenCalledWith({
      data: {
        amountCents: 600,
        userId: "player-1",
        raffleId: "raffle-1",
        provider: "SYNCPAY",
        providerId: "syncpay:creating",
      },
    });
    expect(createSyncPayPixCharge).toHaveBeenCalledWith({
      amountCents: 600,
      description: "Gamer Lucky - pagamento combined-payment",
      customerName: "Player One",
      customerEmail: "player@example.com",
    });
    expect(paymentModel.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: { providerId: "syncpay-transaction-1", pixCode: "000201pix-code" },
    }));
  });

  it("reuses an existing Pix without creating a duplicate charge", async () => {
    const existing = {
      ...pendingEntries[0],
      paymentBatch: {
        ...pendingEntries[0].paymentBatch,
        amountCents: 300,
        status: "PENDING",
        provider: "SYNCPAY",
        providerId: "syncpay-existing",
        pixCode: "existing-pix-code",
      },
    };
    entryModel.findMany.mockResolvedValue([existing]);

    const response = await POST(request());
    await expect(response.json()).resolves.toEqual({ paymentId: "old-payment-1", reused: true });

    expect(response.status).toBe(200);
    expect(createSyncPayPixCharge).not.toHaveBeenCalled();
    expect(transactionModel.$transaction).not.toHaveBeenCalled();
  });

  it("does not replace a Pix still being processed by SyncPay", async () => {
    entryModel.findMany.mockResolvedValue([{
      ...pendingEntries[0],
      paymentBatch: {
        ...pendingEntries[0].paymentBatch,
        status: "PENDING",
        provider: "SYNCPAY",
        providerId: "syncpay:creating",
        pixCode: null,
      },
    }]);

    const response = await POST(request());
    const body = await response.json();

    expect(response.status).toBe(409);
    expect(body.error).toContain("não permite cancelar");
    expect(createSyncPayPixCharge).not.toHaveBeenCalled();
  });
});
