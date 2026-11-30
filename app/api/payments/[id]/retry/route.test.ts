import { NextRequest } from "next/server";
import { POST } from "@/app/api/payments/[id]/retry/route";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  createMercadoPagoPixOrder,
  getMercadoPagoReadiness,
  isMercadoPagoConfigured,
} from "@/lib/payments";

jest.mock("@/lib/auth", () => ({ requireUser: jest.fn() }));
jest.mock("@/lib/db", () => ({
  db: { payment: { findUnique: jest.fn(), update: jest.fn(), updateMany: jest.fn() } },
}));
jest.mock("@/lib/payments", () => ({
  cancelMercadoPagoOrder: jest.fn(),
  createMercadoPagoPixOrder: jest.fn(),
  getMercadoPagoReadiness: jest.fn(),
  isMercadoPagoConfigured: jest.fn(),
}));

describe("POST /api/payments/[id]/retry", () => {
  const mockedPayment = db.payment as unknown as { findUnique: jest.Mock; update: jest.Mock; updateMany: jest.Mock };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(requireUser).mockResolvedValue({
      id: "player-1",
      email: "player@example.com",
    } as never);
    jest.mocked(isMercadoPagoConfigured).mockReturnValue(true);
    jest.mocked(getMercadoPagoReadiness).mockReturnValue({ ready: true, missingEnvironmentVariables: [] });
    mockedPayment.findUnique.mockResolvedValue({
      id: "payment-1",
      amountCents: 500,
      status: "PENDING",
      providerId: null,
      pixPayload: null,
      qrCodeDataUrl: null,
      entries: [{
        userId: "player-1",
        number: 7,
        raffle: { title: "Game giveaway" },
      }],
      entry: null,
    });
    mockedPayment.updateMany.mockResolvedValue({ count: 1 });
    jest.mocked(createMercadoPagoPixOrder).mockResolvedValue({
      providerId: "mp-order-1",
      pixPayload: "pix-code",
      qrCodeDataUrl: "data:image/png;base64,abc",
    });
  });

  it("reuses the local payment ID as the idempotent Order and persists its QR", async () => {
    const request = new NextRequest("https://example.test/api/payments/payment-1/retry", { method: "POST" });

    const response = await POST(request, { params: Promise.resolve({ id: "payment-1" }) });

    expect(response.status).toBe(200);
    expect(createMercadoPagoPixOrder).toHaveBeenCalledWith({
      paymentId: "payment-1",
      amountCents: 500,
      description: "Game giveaway - números 7",
      payerEmail: "player@example.com",
    });
    expect(mockedPayment.updateMany).toHaveBeenCalledWith({
      where: { id: "payment-1", status: "PENDING" },
      data: expect.objectContaining({
        providerId: "mp-order-1",
        pixPayload: "pix-code",
        qrCodeDataUrl: "data:image/png;base64,abc",
      }),
    });
  });

  it("does not create an order for another user's payment", async () => {
    mockedPayment.findUnique.mockResolvedValue({
      id: "payment-1",
      status: "PENDING",
      entries: [{ userId: "another-user", raffle: { title: "Game giveaway" } }],
      entry: null,
    });

    const response = await POST(
      new NextRequest("https://example.test/api/payments/payment-1/retry", { method: "POST" }),
      { params: Promise.resolve({ id: "payment-1" }) },
    );

    expect(response.status).toBe(404);
    expect(createMercadoPagoPixOrder).not.toHaveBeenCalled();
  });
});
