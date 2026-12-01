import { NextRequest } from "next/server";
import { GET } from "@/app/api/payments/[id]/status/route";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { findReceivedLivePixPayment, livePixPaymentMatches } from "@/lib/payments";

jest.mock("@/lib/auth", () => ({ requireUser: jest.fn() }));
jest.mock("@/lib/db", () => ({
  db: { payment: { findUnique: jest.fn() }, entry: { updateMany: jest.fn() }, $transaction: jest.fn() },
}));
jest.mock("@/lib/payments", () => ({
  findReceivedLivePixPayment: jest.fn(),
  isLivePixCreationPending: jest.fn(() => false),
  livePixPaymentMatches: jest.fn(),
}));

describe("GET /api/payments/[id]/status", () => {
  const paymentModel = db.payment as unknown as { findUnique: jest.Mock };
  const transactionModel = db as unknown as { $transaction: jest.Mock };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(requireUser).mockResolvedValue({ id: "player-1" } as never);
  });

  it("returns confirmed status only to a participant who owns an entry", async () => {
    paymentModel.findUnique.mockResolvedValue({
      status: "PAID",
      userId: "player-1",
      entries: [{ id: "entry-1", userId: "player-1" }],
      entry: null,
    });

    const response = await GET(
      new NextRequest("https://example.test/api/payments/payment-1/status"),
      { params: Promise.resolve({ id: "payment-1" }) },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ status: "PAID" });
    expect(findReceivedLivePixPayment).not.toHaveBeenCalled();
  });

  it("does not reveal a payment status to another user", async () => {
    paymentModel.findUnique.mockResolvedValue({
      status: "PAID",
      userId: "player-1",
      entries: [{ id: "entry-1", userId: "someone-else" }],
      entry: null,
    });

    const response = await GET(
      new NextRequest("https://example.test/api/payments/payment-1/status"),
      { params: Promise.resolve({ id: "payment-1" }) },
    );

    expect(response.status).toBe(404);
  });

  it("settles a pending batch only after a received payment is fetched and its reference and amount match", async () => {
    paymentModel.findUnique
      .mockResolvedValueOnce({
        id: "payment-1",
        userId: "player-1",
        amountCents: 800,
        status: "PENDING",
        provider: "LIVEPIX",
        providerId: "livepix-reference",
        entries: [{ id: "entry-1", userId: "player-1" }],
        entry: null,
      })
      .mockResolvedValueOnce({ status: "PAID" });
    jest.mocked(findReceivedLivePixPayment).mockResolvedValue({
      id: "provider-id",
      reference: "livepix-reference",
      amount: 800,
      currency: "BRL",
    });
    jest.mocked(livePixPaymentMatches).mockReturnValue(true);
    const paymentUpdateMany = jest.fn().mockResolvedValue({ count: 1 });
    const entryUpdateMany = jest.fn();
    transactionModel.$transaction.mockImplementation(async (callback) => callback({
      payment: { updateMany: paymentUpdateMany },
      entry: { updateMany: entryUpdateMany },
    }));

    const response = await GET(
      new NextRequest("https://example.test/api/payments/payment-1/status"),
      { params: Promise.resolve({ id: "payment-1" }) },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ status: "PAID" });
    expect(paymentUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "payment-1", provider: "LIVEPIX", providerId: "livepix-reference", status: "PENDING" },
    }));
    expect(entryUpdateMany).toHaveBeenCalledWith({
      where: { id: { in: ["entry-1"] }, status: "PENDING" },
      data: { status: "PAID" },
    });
  });
});
