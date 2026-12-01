import { NextRequest } from "next/server";
import { POST } from "@/app/api/payments/[id]/retry/route";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { createLivePixPayment, getLivePixReadiness, isLivePixConfigured } from "@/lib/payments";

jest.mock("@/lib/auth", () => ({ requireUser: jest.fn() }));
jest.mock("@/lib/db", () => ({
  db: { payment: { findUnique: jest.fn(), updateMany: jest.fn() } },
}));
jest.mock("@/lib/payments", () => ({
  LIVEPIX_PAYMENT_CREATING: "livepix:creating",
  LivePixApiError: class LivePixApiError extends Error {
    constructor(readonly operation: string, readonly status: number) { super(`LIVEPIX_PROVIDER_ERROR_${status}`); }
  },
  createLivePixPayment: jest.fn(),
  getLivePixReadiness: jest.fn(),
  isLivePixConfigured: jest.fn(),
  isLivePixCreationPending: jest.fn((id) => id === "livepix:creating"),
}));

describe("POST /api/payments/[id]/retry", () => {
  const mockedPayment = db.payment as unknown as { findUnique: jest.Mock; updateMany: jest.Mock };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(requireUser).mockResolvedValue({ id: "player-1" } as never);
    jest.mocked(isLivePixConfigured).mockReturnValue(true);
    jest.mocked(getLivePixReadiness).mockReturnValue({ ready: true, missingEnvironmentVariables: [] });
    mockedPayment.findUnique.mockResolvedValue({
      id: "payment-1",
      amountCents: 500,
      status: "PENDING",
      provider: null,
      providerId: null,
      pixPayload: null,
      qrCodeDataUrl: null,
      entries: [{ userId: "player-1", raffle: { title: "Game giveaway" } }],
      entry: null,
    });
    mockedPayment.updateMany.mockResolvedValue({ count: 1 });
    jest.mocked(createLivePixPayment).mockResolvedValue({
      providerId: "livepix-reference",
      pixPayload: "https://checkout.livepix.gg/session",
      qrCodeDataUrl: "data:image/png;base64,abc",
    });
  });

  it("claims a local pending payment before creating and saving the LivePix checkout", async () => {
    const request = new NextRequest("https://example.test/api/payments/payment-1/retry", { method: "POST" });

    const response = await POST(request, { params: Promise.resolve({ id: "payment-1" }) });

    expect(response.status).toBe(200);
    expect(createLivePixPayment).toHaveBeenCalledWith({ paymentId: "payment-1", amountCents: 500 });
    expect(mockedPayment.updateMany).toHaveBeenNthCalledWith(1, {
      where: { id: "payment-1", status: "PENDING", providerId: null },
      data: { provider: "LIVEPIX", providerId: "livepix:creating" },
    });
    expect(mockedPayment.updateMany).toHaveBeenNthCalledWith(2, {
      where: {
        id: "payment-1",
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

  it("reuses an existing LivePix checkout without creating another request", async () => {
    mockedPayment.findUnique.mockResolvedValue({
      id: "payment-1",
      amountCents: 500,
      status: "PENDING",
      provider: "LIVEPIX",
      providerId: "livepix-reference",
      pixPayload: "https://checkout.livepix.gg/session",
      qrCodeDataUrl: "data:image/png;base64,abc",
      entries: [{ userId: "player-1" }],
      entry: null,
    });

    const response = await POST(
      new NextRequest("https://example.test/api/payments/payment-1/retry", { method: "POST" }),
      { params: Promise.resolve({ id: "payment-1" }) },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ paymentId: "payment-1", reused: true });
    expect(createLivePixPayment).not.toHaveBeenCalled();
  });

  it("does not create a checkout for another user's payment", async () => {
    mockedPayment.findUnique.mockResolvedValue({
      id: "payment-1",
      status: "PENDING",
      entries: [{ userId: "another-user" }],
      entry: null,
    });

    const response = await POST(
      new NextRequest("https://example.test/api/payments/payment-1/retry", { method: "POST" }),
      { params: Promise.resolve({ id: "payment-1" }) },
    );

    expect(response.status).toBe(404);
    expect(createLivePixPayment).not.toHaveBeenCalled();
  });

  it("does not repeat ambiguous provider requests", async () => {
    mockedPayment.findUnique.mockResolvedValue({
      id: "payment-1",
      amountCents: 500,
      status: "PENDING",
      provider: "LIVEPIX",
      providerId: "livepix:creating",
      entries: [{ userId: "player-1" }],
      entry: null,
    });

    const response = await POST(
      new NextRequest("https://example.test/api/payments/payment-1/retry", { method: "POST" }),
      { params: Promise.resolve({ id: "payment-1" }) },
    );

    expect(response.status).toBe(409);
    expect(createLivePixPayment).not.toHaveBeenCalled();
  });
});
