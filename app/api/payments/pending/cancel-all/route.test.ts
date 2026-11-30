import { POST } from "@/app/api/payments/pending/cancel-all/route";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  cancelMercadoPagoOrder,
  isMercadoPagoApiConfigured,
  isMercadoPagoOrderPaid,
} from "@/lib/payments";

jest.mock("@/lib/auth", () => ({ requireUser: jest.fn() }));
jest.mock("@/lib/db", () => ({
  db: {
    entry: { findMany: jest.fn() },
    payment: { findUnique: jest.fn(), updateMany: jest.fn() },
    $transaction: jest.fn(),
  },
}));
jest.mock("@/lib/payments", () => ({
  cancelMercadoPagoOrder: jest.fn(),
  getMercadoPagoApiReadiness: jest.fn(() => ({ ready: true, missingEnvironmentVariables: [] })),
  isMercadoPagoApiConfigured: jest.fn(),
  isMercadoPagoOrderPaid: jest.fn(),
}));

describe("POST /api/payments/pending/cancel-all", () => {
  const entries = db.entry as unknown as { findMany: jest.Mock };
  const transaction = db as unknown as { $transaction: jest.Mock };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, "warn").mockImplementation(() => {});
    jest.spyOn(console, "error").mockImplementation(() => {});
    jest.mocked(requireUser).mockResolvedValue({ id: "player-1" } as never);
    jest.mocked(isMercadoPagoApiConfigured).mockReturnValue(true);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("fails local pending payments and releases only the authenticated user's entries", async () => {
    entries.findMany.mockResolvedValue([{
      id: "entry-1",
      userId: "player-1",
      status: "PENDING",
      paymentId: "payment-1",
      paymentBatch: {
        id: "payment-1",
        amountCents: 500,
        status: "PENDING",
        providerId: null,
        entryId: null,
      },
      payment: null,
    }]);
    const tx = {
      payment: {
        findUnique: jest.fn().mockResolvedValue({
          id: "payment-1",
          status: "PENDING",
          entryId: null,
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      entry: {
        findMany: jest.fn().mockResolvedValue([{ id: "entry-1" }]),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    transaction.$transaction.mockImplementation(async (callback) => callback(tx));

    const response = await POST();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({ ok: true, cancelledEntries: 1, confirmedEntries: 0 });
    expect(tx.payment.updateMany).toHaveBeenCalledWith({
      where: { id: "payment-1", status: "PENDING" },
      data: { status: "FAILED", entryId: null },
    });
    expect(tx.entry.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ["entry-1"] }, userId: "player-1", status: "PENDING" },
    });
    expect(cancelMercadoPagoOrder).not.toHaveBeenCalled();
  });

  it("does not release entries if the Mercado Pago Order cannot be cancelled", async () => {
    entries.findMany.mockResolvedValue([{
      id: "entry-1",
      userId: "player-1",
      status: "PENDING",
      paymentId: "payment-1",
      paymentBatch: {
        id: "payment-1",
        amountCents: 500,
        status: "PENDING",
        providerId: "mp-order-1",
        entryId: null,
      },
      payment: null,
    }]);
    jest.mocked(cancelMercadoPagoOrder).mockResolvedValue({
      id: "mp-order-1",
      external_reference: "payment-1",
      total_amount: "5.00",
      status: "action_required",
    });
    jest.mocked(isMercadoPagoOrderPaid).mockReturnValue(false);

    const response = await POST();
    const body = await response.json();

    expect(response.status).toBe(409);
    expect(body.blockedPayments).toBe(1);
    expect(transaction.$transaction).toHaveBeenCalled();
  });

  it("cancels the remote Order before releasing its reservation", async () => {
    entries.findMany.mockResolvedValue([{
      id: "entry-1",
      userId: "player-1",
      status: "PENDING",
      paymentId: "payment-1",
      paymentBatch: {
        id: "payment-1",
        amountCents: 500,
        status: "PENDING",
        providerId: "mp-order-1",
        entryId: null,
      },
      payment: null,
    }]);
    jest.mocked(cancelMercadoPagoOrder).mockResolvedValue({
      id: "mp-order-1",
      external_reference: "payment-1",
      status: "cancelled",
    });
    const tx = {
      payment: {
        findUnique: jest.fn().mockResolvedValue({ id: "payment-1", status: "PENDING", entryId: null }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      entry: {
        findMany: jest.fn().mockResolvedValue([{ id: "entry-1" }]),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    transaction.$transaction.mockImplementation(async (callback) => callback(tx));

    const response = await POST();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.cancelledEntries).toBe(1);
    expect(cancelMercadoPagoOrder).toHaveBeenCalledWith("mp-order-1");
    expect(tx.entry.deleteMany).toHaveBeenCalled();
  });
});
