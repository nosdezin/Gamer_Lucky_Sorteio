import { POST } from "@/app/api/payments/pending/pay-all/route";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { cancelMercadoPagoOrder, createMercadoPagoPixOrder, isMercadoPagoConfigured } from "@/lib/payments";

jest.mock("@/lib/auth", () => ({ requireUser: jest.fn() }));
jest.mock("@/lib/db", () => ({
  db: {
    entry: { findMany: jest.fn() },
    payment: { updateMany: jest.fn() },
    $transaction: jest.fn(),
  },
}));
jest.mock("@/lib/payments", () => ({
  cancelMercadoPagoOrder: jest.fn(),
  createMercadoPagoPixOrder: jest.fn(),
  getMercadoPagoReadiness: jest.fn(() => ({ ready: true, missingEnvironmentVariables: [] })),
  isMercadoPagoConfigured: jest.fn(),
  isMercadoPagoOrderPaid: jest.fn(),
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
    jest.mocked(requireUser).mockResolvedValue({
      id: "player-1",
      email: "player@example.com",
    } as never);
    jest.mocked(isMercadoPagoConfigured).mockReturnValue(true);
    entryModel.findMany.mockResolvedValue([firstPendingEntry, secondPendingEntry]);
    paymentModel.updateMany.mockResolvedValue({ count: 2 });
    jest.mocked(createMercadoPagoPixOrder).mockResolvedValue({
      providerId: "new-mp-order",
      pixPayload: "pix-copy-paste",
      qrCodeDataUrl: "data:image/png;base64,abc",
    });
  });

  it("consolidates pending entries across raffles using the sum of server prices", async () => {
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

    const response = await POST();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.paymentId).toBe("combined-payment");
    expect(tx.payment.create).toHaveBeenCalledWith({ data: { amountCents: 750, userId: "player-1" } });
    expect(tx.entry.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: { in: ["entry-1", "entry-2"] }, status: "PENDING" }),
      data: { paymentId: "combined-payment" },
    }));
    expect(createMercadoPagoPixOrder).toHaveBeenCalledWith(expect.objectContaining({
      paymentId: "combined-payment",
      amountCents: 750,
      payerEmail: "player@example.com",
      description: expect.stringContaining("Game One, Game Two"),
    }));
    expect(cancelMercadoPagoOrder).not.toHaveBeenCalled();
  });

  it("reuses a single existing pending QR instead of creating a duplicate charge", async () => {
    entryModel.findMany.mockResolvedValue([{
      ...firstPendingEntry,
      paymentBatch: {
        ...firstPendingEntry.paymentBatch,
        amountCents: 300,
        providerId: "existing-order",
        pixPayload: "existing-pix",
        qrCodeDataUrl: "data:image/png;base64,existing",
      },
    }]);

    const response = await POST();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.paymentId).toBe("old-payment-1");
    expect(body.reused).toBe(true);
    expect(transactionModel.$transaction).not.toHaveBeenCalled();
    expect(createMercadoPagoPixOrder).not.toHaveBeenCalled();
  });

  it("cancels old provider Orders before merging their entries into one new charge", async () => {
    const activeEntry = {
      ...firstPendingEntry,
      paymentBatch: {
        ...firstPendingEntry.paymentBatch,
        providerId: "old-mp-order",
        pixPayload: "old-pix-code",
        qrCodeDataUrl: "data:image/png;base64,old",
      },
    };
    entryModel.findMany.mockResolvedValue([activeEntry, secondPendingEntry]);
    jest.mocked(cancelMercadoPagoOrder).mockResolvedValue({
      id: "old-mp-order",
      external_reference: "old-payment-1",
      status: "cancelled",
    });
    const tx = {
      entry: {
        findMany: jest.fn().mockResolvedValue([activeEntry, secondPendingEntry]),
        updateMany: jest.fn().mockResolvedValue({ count: 2 }),
      },
      payment: {
        create: jest.fn().mockResolvedValue({ id: "combined-payment" }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    transactionModel.$transaction.mockImplementation(async (callback) => callback(tx));

    const response = await POST();

    expect(response.status).toBe(200);
    expect(cancelMercadoPagoOrder).toHaveBeenCalledWith("old-mp-order");
    expect(createMercadoPagoPixOrder).toHaveBeenCalledWith(expect.objectContaining({
      paymentId: "combined-payment",
      amountCents: 750,
    }));
  });

  it("does not create a combined charge if entries changed concurrently", async () => {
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
    expect(createMercadoPagoPixOrder).not.toHaveBeenCalled();
  });
});
