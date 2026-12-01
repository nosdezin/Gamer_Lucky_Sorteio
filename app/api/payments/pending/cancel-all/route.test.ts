import { POST } from "@/app/api/payments/pending/cancel-all/route";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { findReceivedLivePixPayment, livePixPaymentMatches } from "@/lib/payments";

jest.mock("@/lib/auth", () => ({ requireUser: jest.fn() }));
jest.mock("@/lib/db", () => ({
  db: {
    entry: { findMany: jest.fn() },
    payment: { findUnique: jest.fn() },
    $transaction: jest.fn(),
  },
}));
jest.mock("@/lib/payments", () => ({
  findReceivedLivePixPayment: jest.fn(),
  livePixPaymentMatches: jest.fn(),
}));

describe("POST /api/payments/pending/cancel-all", () => {
  const entries = db.entry as unknown as { findMany: jest.Mock };
  const transactionModel = db as unknown as { $transaction: jest.Mock };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(requireUser).mockResolvedValue({ id: "player-1" } as never);
  });

  it("releases local reservations that were never submitted to a payment provider", async () => {
    entries.findMany.mockResolvedValue([{
      id: "entry-1",
      userId: "player-1",
      status: "PENDING",
      paymentId: "payment-1",
      paymentBatch: {
        id: "payment-1",
        amountCents: 500,
        status: "PENDING",
        provider: null,
        providerId: null,
        entryId: null,
      },
      payment: null,
    }]);
    const tx = {
      payment: {
        findUnique: jest.fn().mockResolvedValue({ id: "payment-1", status: "PENDING", providerId: null, entryId: null }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      entry: {
        findMany: jest.fn().mockResolvedValue([{ id: "entry-1" }]),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    transactionModel.$transaction.mockImplementation(async (callback) => callback(tx));

    const response = await POST();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({ ok: true, cancelledEntries: 1, confirmedEntries: 0 });
    expect(tx.payment.updateMany).toHaveBeenCalledWith({
      where: { id: "payment-1", status: "PENDING", providerId: null },
      data: { status: "FAILED", entryId: null },
    });
    expect(tx.entry.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ["entry-1"] }, userId: "player-1", status: "PENDING" },
    });
    expect(findReceivedLivePixPayment).not.toHaveBeenCalled();
  });

  it("releases legacy single-entry reservations after clearing their payment link", async () => {
    entries.findMany.mockResolvedValue([{
      id: "legacy-entry-1",
      userId: "player-1",
      status: "PENDING",
      paymentId: null,
      paymentBatch: null,
      payment: {
        id: "legacy-payment-1",
        amountCents: 500,
        status: "PENDING",
        provider: null,
        providerId: null,
        entryId: "legacy-entry-1",
      },
    }]);
    const txEntryFindMany = jest.fn().mockResolvedValue([{ id: "legacy-entry-1" }]);
    const txEntryDeleteMany = jest.fn().mockResolvedValue({ count: 1 });
    const tx = {
      payment: {
        findUnique: jest.fn().mockResolvedValue({
          id: "legacy-payment-1",
          status: "PENDING",
          providerId: null,
          entryId: "legacy-entry-1",
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      entry: { findMany: txEntryFindMany, deleteMany: txEntryDeleteMany },
    };
    transactionModel.$transaction.mockImplementation(async (callback) => callback(tx));

    const response = await POST();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.cancelledEntries).toBe(1);
    expect(txEntryFindMany).toHaveBeenCalledWith({
      where: {
        userId: "player-1",
        status: "PENDING",
        OR: [{ paymentId: "legacy-payment-1" }, { id: "legacy-entry-1" }],
      },
      select: { id: true },
    });
    expect(txEntryDeleteMany).toHaveBeenCalledWith({
      where: { id: { in: ["legacy-entry-1"] }, userId: "player-1", status: "PENDING" },
    });
  });

  it("keeps a LivePix-backed reservation when the provider has no cancellation endpoint", async () => {
    entries.findMany.mockResolvedValue([{
      id: "entry-1",
      userId: "player-1",
      status: "PENDING",
      paymentId: "payment-1",
      paymentBatch: {
        id: "payment-1",
        amountCents: 500,
        status: "PENDING",
        provider: "LIVEPIX",
        providerId: "livepix-reference",
        entryId: null,
      },
      payment: null,
    }]);
    jest.mocked(findReceivedLivePixPayment).mockResolvedValue(null);
    transactionModel.$transaction.mockImplementation(async (callback) => callback({
      payment: { findUnique: jest.fn() },
      entry: { findMany: jest.fn(), deleteMany: jest.fn() },
    }));

    const response = await POST();
    const body = await response.json();

    expect(response.status).toBe(409);
    expect(body.blockedPayments).toBe(1);
    expect(body.cancelledEntries).toBe(0);
    expect(findReceivedLivePixPayment).toHaveBeenCalledWith("livepix-reference");
    expect(transactionModel.$transaction).toHaveBeenCalled();
  });

  it("reconciles an already received payment instead of releasing its entries", async () => {
    entries.findMany.mockResolvedValue([{
      id: "entry-1",
      userId: "player-1",
      status: "PENDING",
      paymentId: "payment-1",
      paymentBatch: {
        id: "payment-1",
        amountCents: 500,
        status: "PENDING",
        provider: "LIVEPIX",
        providerId: "livepix-reference",
        entryId: null,
      },
      payment: null,
    }]);
    jest.mocked(findReceivedLivePixPayment).mockResolvedValue({
      id: "provider-payment",
      reference: "livepix-reference",
      amount: 500,
      currency: "BRL",
    });
    jest.mocked(livePixPaymentMatches).mockReturnValue(true);
    const paymentUpdateMany = jest.fn().mockResolvedValue({ count: 1 });
    const entryUpdateMany = jest.fn().mockResolvedValue({ count: 1 });
    transactionModel.$transaction.mockImplementation(async (callback) => callback({
      payment: {
        findUnique: jest.fn().mockResolvedValue({
          id: "payment-1",
          status: "PENDING",
          provider: "LIVEPIX",
          providerId: "livepix-reference",
          entryId: null,
        }),
        updateMany: paymentUpdateMany,
      },
      entry: {
        updateMany: entryUpdateMany,
        findMany: jest.fn(),
        deleteMany: jest.fn(),
      },
    }));

    const response = await POST();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.confirmedEntries).toBe(1);
    expect(body.cancelledEntries).toBe(0);
    expect(paymentUpdateMany).toHaveBeenCalledWith({
      where: { id: "payment-1", provider: "LIVEPIX", providerId: "livepix-reference", status: "PENDING" },
      data: { status: "PAID" },
    });
    expect(entryUpdateMany).toHaveBeenCalledWith({
      where: { paymentId: "payment-1", status: "PENDING" },
      data: { status: "PAID" },
    });
  });
});
