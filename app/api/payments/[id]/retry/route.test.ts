import { NextRequest } from "next/server";
import { POST } from "@/app/api/payments/[id]/retry/route";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  createSyncPayPixCharge,
  getSyncPayReadiness,
  isSyncPayConfigured,
} from "@/lib/payments";

jest.mock("@/lib/auth", () => ({ requireUser: jest.fn() }));
jest.mock("@/lib/db", () => ({
  db: { payment: { findUnique: jest.fn(), updateMany: jest.fn() } },
}));
jest.mock("@/lib/payments", () => ({
  SYNCPAY_PAYMENT_CREATING: "syncpay:creating",
  SyncPayError: class SyncPayError extends Error {
    constructor(readonly operation: string, readonly statusCode: number | null) { super(`SYNCPAY_PROVIDER_ERROR_${statusCode}`); }
  },
  createSyncPayPixCharge: jest.fn(),
  getSyncPayReadiness: jest.fn(),
  isSyncPayConfigured: jest.fn(),
  isSyncPayCreationPending: jest.fn((id) => id === "syncpay:creating"),
}));

describe("POST /api/payments/[id]/retry", () => {
  const mockedPayment = db.payment as unknown as { findUnique: jest.Mock; updateMany: jest.Mock };
  const user = { id: "player-1", name: "Player One", email: "player@example.com" };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(requireUser).mockResolvedValue(user as never);
    jest.mocked(isSyncPayConfigured).mockReturnValue(true);
    jest.mocked(getSyncPayReadiness).mockReturnValue({ ready: true, missingEnvironmentVariables: [] });
    mockedPayment.findUnique.mockResolvedValue({
      id: "payment-1",
      userId: "player-1",
      amountCents: 500,
      status: "PENDING",
      provider: null,
      providerId: null,
      entries: [{ userId: "player-1" }],
      entry: null,
    });
    mockedPayment.updateMany.mockResolvedValue({ count: 1 });
    jest.mocked(createSyncPayPixCharge).mockResolvedValue({
      providerId: "syncpay-transaction-1",
      pixCode: "pix-code",
    });
  });

  function request() {
    return POST(
      new NextRequest("https://example.test/api/payments/payment-1/retry", { method: "POST" }),
      { params: Promise.resolve({ id: "payment-1" }) },
    );
  }

  it("claims a local payment before creating and saving its Pix code", async () => {
    const response = await request();

    expect(response.status).toBe(200);
    expect(createSyncPayPixCharge).toHaveBeenCalledWith({
      amountCents: 500,
      description: "Gamer Lucky - pagamento payment-1",
      customerName: "Player One",
      customerEmail: "player@example.com",
    });
    expect(mockedPayment.updateMany).toHaveBeenNthCalledWith(1, {
      where: { id: "payment-1", status: "PENDING", providerId: null },
      data: { provider: "SYNCPAY", providerId: "syncpay:creating", userId: "player-1" },
    });
    expect(mockedPayment.updateMany).toHaveBeenNthCalledWith(2, {
      where: {
        id: "payment-1",
        status: "PENDING",
        provider: "SYNCPAY",
        providerId: "syncpay:creating",
      },
      data: { providerId: "syncpay-transaction-1", pixCode: "pix-code" },
    });
  });

  it("reuses an existing SyncPay transaction instead of creating another", async () => {
    mockedPayment.findUnique.mockResolvedValue({
      id: "payment-1",
      status: "PENDING",
      provider: "SYNCPAY",
      providerId: "syncpay-existing",
      pixCode: "existing-pix",
      entries: [{ userId: "player-1" }],
      entry: null,
    });

    const response = await request();
    await expect(response.json()).resolves.toEqual({ paymentId: "payment-1", reused: true });
    expect(createSyncPayPixCharge).not.toHaveBeenCalled();
  });

  it("does not repeat an ambiguous request because SyncPay has no idempotency key", async () => {
    mockedPayment.findUnique.mockResolvedValue({
      id: "payment-1",
      userId: "player-1",
      amountCents: 500,
      status: "PENDING",
      provider: "SYNCPAY",
      providerId: "syncpay:creating",
      entries: [{ userId: "player-1" }],
      entry: null,
    });

    const response = await request();

    expect(response.status).toBe(409);
    expect(createSyncPayPixCharge).not.toHaveBeenCalled();
  });

  it("does not create a charge for a payment owned by another user", async () => {
    mockedPayment.findUnique.mockResolvedValue({
      id: "payment-1",
      status: "PENDING",
      entries: [{ userId: "another-user" }],
      entry: null,
    });

    const response = await request();
    expect(response.status).toBe(404);
    expect(createSyncPayPixCharge).not.toHaveBeenCalled();
  });
});
