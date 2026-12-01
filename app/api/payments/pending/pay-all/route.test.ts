import { POST } from "@/app/api/payments/pending/pay-all/route";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { createLivePixPayment, isLivePixConfigured } from "@/lib/payments";

jest.mock("@/lib/auth", () => ({ requireUser: jest.fn() }));
jest.mock("@/lib/db", () => ({
  db: {
    entry: { findMany: jest.fn() },
    payment: { updateMany: jest.fn() },
    $transaction: jest.fn(),
  },
}));
jest.mock("@/lib/payments", () => ({
  LIVEPIX_PAYMENT_CREATING: "livepix:creating",
  LivePixApiError: class LivePixApiError extends Error {
    constructor(readonly operation: string, readonly status: number) { super(`LIVEPIX_PROVIDER_ERROR_${status}`); }
  },
  createLivePixPayment: jest.fn(),
  getLivePixReadiness: jest.fn(() => ({ ready: true, missingEnvironmentVariables: [] })),
  isLivePixConfigured: jest.fn(),
  isLivePixCreationPending: jest.fn((id) => id === "livepix:creating"),
}));

const firstPendingEntry = {
  id: "entry-1",
  number: 2,
  status: "PENDING" as const,
  paymentId: "old-payment-1",
  raffle: { id: "raffle-1", title: "Game One", priceCents: 300 },
  paymentBatch: {
    id: "old-payment-1",
    amountCents: 300,
    status: "PENDING",
    provider: null,
    providerId: null,
    pixPayload: null,
    qrCodeDataUrl: null,
  },
  payment: null,
};
const secondPendingEntry = {
  id: "entry-2",
  number: 9,
  status: "PENDING" as const,
  paymentId: "old-payment-2",
  raffle: { id: "raffle-2", title: "Game Two", priceCents: 450 },
  paymentBatch: {
    id: "old-payment-2",
    amountCents: 450,
    status: "PENDING",
    provider: null,
    providerId: null,
    pixPayload: null,
    qrCodeDataUrl: null,
  },
  payment: null,
};

describe("POST /api/payments/pending/pay-all", () => {
  const entryModel = db.entry as unknown as { findMany: jest.Mock };
  const paymentModel = db.payment as unknown as { updateMany: jest.Mock };
  const transactionModel = db as unknown as { $transaction: jest.Mock };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(requireUser).mockResolvedValue({ id: "player-1", email: "player@example.com" } as never);
    jest.mocked(isLivePixConfigured).mockReturnValue(true);
    entryModel.findMany.mockResolvedValue([firstPendingEntry, secondPendingEntry]);
    jest.mocked(createLivePixPayment).mockResolvedValue({
      providerId: "livepix-reference",
      pixPayload: "https://checkout.livepix.gg/session",
      qrCodeDataUrl: "data:image/png;base64,abc",
    });
  });

  it("consolidates pending entries across raffles using the server-calculated total", async () => {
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

    const response = await POST();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.paymentId).toBe("combined-payment");
    expect(tx.payment.create).toHaveBeenCalledWith({
      data: {
        amountCents: 750,
        userId: "player-1",
        provider: "LIVEPIX",
        providerId: "livepix:creating",
      },
    });
    expect(tx.entry.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: { in: ["entry-1", "entry-2"] }, status: "PENDING" }),
      data: { paymentId: "combined-payment" },
    }));
    expect(createLivePixPayment).toHaveBeenCalledWith({
      paymentId: "combined-payment",
      amountCents: 750,
    });
    expect(paymentModel.updateMany).toHaveBeenCalledWith({
      where: {
        id: "combined-payment",
        status: "PENDING",
        provider: "LIVEPIX",
        providerId: "livepix:creating",
      },
      data: {
        providerId: "livepix-reference",
        pixPayload: "https://checkout.livepix.gg/session",
        qrCodeDataUrl: "data:image/png;base64,abc",
      },
    });
  });

  it("reuses a single existing LivePix checkout instead of creating a duplicate", async () => {
    entryModel.findMany.mockResolvedValue([{
      ...firstPendingEntry,
      paymentBatch: {
        ...firstPendingEntry.paymentBatch,
        provider: "LIVEPIX",
        amountCents: 300,
        providerId: "livepix-reference",
        pixPayload: "https://checkout.livepix.gg/existing",
        qrCodeDataUrl: "data:image/png;base64,existing",
      },
    }]);

    const response = await POST();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({ paymentId: "old-payment-1", reused: true });
    expect(transactionModel.$transaction).not.toHaveBeenCalled();
    expect(createLivePixPayment).not.toHaveBeenCalled();
  });

  it("does not create another checkout for a legacy provider payment that cannot be cancelled", async () => {
    entryModel.findMany.mockResolvedValue([{
      ...firstPendingEntry,
      paymentBatch: {
        ...firstPendingEntry.paymentBatch,
        provider: "LEGACY",
        providerId: "legacy-reference",
        pixPayload: "old-provider-data",
        qrCodeDataUrl: "data:image/png;base64,old",
      },
    }]);

    const response = await POST();

    expect(response.status).toBe(409);
    expect(createLivePixPayment).not.toHaveBeenCalled();
    expect(transactionModel.$transaction).not.toHaveBeenCalled();
  });

  it("does not retry a provider request with an ambiguous result", async () => {
    entryModel.findMany.mockResolvedValue([{
      ...firstPendingEntry,
      paymentBatch: {
        ...firstPendingEntry.paymentBatch,
        provider: "LIVEPIX",
        providerId: "livepix:creating",
      },
    }]);

    const response = await POST();

    expect(response.status).toBe(409);
    expect(createLivePixPayment).not.toHaveBeenCalled();
  });

  it("does not create a checkout when concurrent entry changes prevent a complete reservation", async () => {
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

    const response = await POST();
    const body = await response.json();

    expect(response.status).toBe(409);
    expect(body.error).toContain("mudaram");
    expect(createLivePixPayment).not.toHaveBeenCalled();
  });
});
