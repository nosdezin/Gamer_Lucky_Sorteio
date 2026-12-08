import { POST } from "@/app/api/raffles/[id]/entries/route";
import { NextRequest } from "next/server";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { expirePendingReservations } from "@/lib/reservations";
import { createSyncPayPixCharge, getSyncPayReadiness, isSyncPayConfigured } from "@/lib/payments";

jest.mock("@/lib/auth", () => ({ requireUser: jest.fn() }));
jest.mock("@/lib/reservations", () => ({ expirePendingReservations: jest.fn() }));
jest.mock("@/lib/db", () => ({
  db: {
    raffle: { findUnique: jest.fn() },
    user: { findUnique: jest.fn() },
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
  getSyncPayReadiness: jest.fn(),
  isSyncPayConfigured: jest.fn(),
}));

describe("POST /api/raffles/[id]/entries", () => {
  const mockedDb = db as unknown as {
    raffle: { findUnique: jest.Mock };
    user: { findUnique: jest.Mock };
    payment: { updateMany: jest.Mock };
    $transaction: jest.Mock;
  };
  const user = { id: "player-1", name: "Player One", email: "player@example.com" };
  const tx = {
    raffle: { findUnique: jest.fn() },
    entry: { count: jest.fn(), createMany: jest.fn() },
    payment: { create: jest.fn() },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(requireUser).mockResolvedValue(user as never);
    jest.mocked(expirePendingReservations).mockResolvedValue({ releasedEntries: 0, refundPending: 0, blockedPayments: 0 });
    jest.mocked(isSyncPayConfigured).mockReturnValue(true);
    jest.mocked(getSyncPayReadiness).mockReturnValue({ ready: true, missingEnvironmentVariables: [] });
    mockedDb.raffle.findUnique.mockResolvedValue({
      id: "raffle-1",
      status: "OPEN",
      entryLimit: 10,
      priceCents: 500,
      endsAt: null,
    });
    mockedDb.user.findUnique.mockResolvedValue({ profileCompleted: true, instagramHandle: "player", xHandle: null });
    tx.raffle.findUnique.mockResolvedValue({ id: "raffle-1", status: "OPEN", endsAt: null, priceCents: 500 });
    tx.entry.count.mockResolvedValue(0);
    tx.entry.createMany.mockResolvedValue({ count: 1 });
    tx.payment.create.mockResolvedValue({ id: "payment-1" });
    mockedDb.$transaction.mockImplementation(async (callback) => callback(tx));
    mockedDb.payment.updateMany.mockResolvedValue({ count: 1 });
    jest.mocked(createSyncPayPixCharge).mockResolvedValue({
      providerId: "syncpay-transaction-1",
      pixCode: "000201pix-code",
    });
  });

  function request() {
    return new NextRequest("https://example.test/api/raffles/raffle-1/entries", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ numbers: [4] }),
    });
  }

  it("reserves selected numbers and creates a server-priced SyncPay Pix charge", async () => {
    const response = await POST(request(), { params: Promise.resolve({ id: "raffle-1" }) });
    const body = await response.json();

    expect(response.status).toBe(201);
    expect(body).toEqual({ numbers: [4], paymentId: "payment-1" });
    expect(tx.payment.create).toHaveBeenCalledWith({
      data: {
        amountCents: 500,
        userId: "player-1",
        raffleId: "raffle-1",
        provider: "SYNCPAY",
        providerId: "syncpay:creating",
      },
    });
    expect(createSyncPayPixCharge).toHaveBeenCalledWith({
      amountCents: 500,
      description: "Gamer Lucky - pagamento payment-1",
      customerName: "Player One",
      customerEmail: "player@example.com",
    });
    expect(mockedDb.payment.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: { providerId: "syncpay-transaction-1", pixCode: "000201pix-code" },
    }));
  });

  it("does not reserve numbers when the SyncPay environment is incomplete", async () => {
    jest.mocked(isSyncPayConfigured).mockReturnValue(false);
    jest.mocked(getSyncPayReadiness).mockReturnValue({
      ready: false,
      missingEnvironmentVariables: ["SYNCPAY_CLIENT_SECRET"],
    });

    const response = await POST(request(), { params: Promise.resolve({ id: "raffle-1" }) });
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(body.code).toBe("SYNCPAY_NOT_CONFIGURED");
    expect(mockedDb.$transaction).not.toHaveBeenCalled();
    expect(createSyncPayPixCharge).not.toHaveBeenCalled();
  });

  it("keeps reservations blocked when the provider result is ambiguous", async () => {
    jest.mocked(createSyncPayPixCharge).mockRejectedValue(new Error("network timeout"));

    const response = await POST(request(), { params: Promise.resolve({ id: "raffle-1" }) });
    const body = await response.json();

    expect(response.status).toBe(502);
    expect(body.error).toContain("não tente gerar outra cobrança");
    expect(mockedDb.payment.updateMany).not.toHaveBeenCalled();
  });
});
