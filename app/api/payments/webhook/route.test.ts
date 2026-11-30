import { NextRequest } from "next/server";
import { POST } from "@/app/api/payments/webhook/route";
import { db } from "@/lib/db";
import { getMercadoPagoOrder, isMercadoPagoOrderPaid, verifyMercadoPagoWebhook } from "@/lib/payments";

jest.mock("@/lib/db", () => ({ db: { $transaction: jest.fn() } }));
jest.mock("@/lib/payments", () => ({
  getMercadoPagoOrder: jest.fn(),
  isMercadoPagoOrderPaid: jest.fn(),
  isMercadoPagoOrderTerminalFailure: jest.fn(),
  verifyMercadoPagoWebhook: jest.fn(),
}));

describe("Mercado Pago Orders webhook", () => {
  const mockedDb = db as unknown as { $transaction: jest.Mock };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, "warn").mockImplementation(() => {});
    jest.mocked(verifyMercadoPagoWebhook).mockReturnValue(true);
    jest.mocked(isMercadoPagoOrderPaid).mockReturnValue(true);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  function makeRequest() {
    return new NextRequest("https://example.test/api/payments/webhook?type=order&data.id=mp-order-1", {
      method: "POST",
      headers: { "x-signature": "ts=123,v1=signature", "x-request-id": "request-1" },
      body: JSON.stringify({ action: "order.updated" }),
    });
  }

  it("verifies the order with Mercado Pago and confirms the complete entry batch", async () => {
    jest.mocked(getMercadoPagoOrder).mockResolvedValue({
      id: "mp-order-1",
      external_reference: "payment-1",
      total_amount: "5.00",
      status: "processed",
      status_detail: "accredited",
    });
    const paymentUpdate = jest.fn();
    const entryUpdateMany = jest.fn();
    const transaction = {
      payment: {
        findUnique: jest.fn().mockResolvedValue({
          id: "payment-1",
          amountCents: 500,
          providerId: "mp-order-1",
          status: "PENDING",
          entries: [{ id: "entry-1" }, { id: "entry-2" }],
          entry: null,
        }),
        update: paymentUpdate,
      },
      entry: { updateMany: entryUpdateMany, deleteMany: jest.fn() },
    };
    mockedDb.$transaction.mockImplementation(async (callback) => callback(transaction));

    const response = await POST(makeRequest());

    expect(response.status).toBe(200);
    expect(getMercadoPagoOrder).toHaveBeenCalledWith("mp-order-1");
    expect(verifyMercadoPagoWebhook).toHaveBeenCalledWith({
      signature: "ts=123,v1=signature",
      requestId: "request-1",
      dataId: "mp-order-1",
    });
    expect(paymentUpdate).toHaveBeenCalledWith({
      where: { id: "payment-1" },
      data: { status: "PAID", providerId: "mp-order-1" },
    });
    expect(entryUpdateMany).toHaveBeenCalledWith({
      where: { id: { in: ["entry-1", "entry-2"] } },
      data: { status: "PAID" },
    });
  });

  it("does not settle a payment when the confirmed Order amount differs", async () => {
    jest.mocked(getMercadoPagoOrder).mockResolvedValue({
      id: "mp-order-1",
      external_reference: "payment-1",
      total_amount: "4.99",
      status: "processed",
      status_detail: "accredited",
    });
    const paymentUpdate = jest.fn();
    const transaction = {
      payment: {
        findUnique: jest.fn().mockResolvedValue({
          id: "payment-1",
          amountCents: 500,
          providerId: "mp-order-1",
          status: "PENDING",
          entries: [{ id: "entry-1" }],
          entry: null,
        }),
        update: paymentUpdate,
      },
      entry: { updateMany: jest.fn(), deleteMany: jest.fn() },
    };
    mockedDb.$transaction.mockImplementation(async (callback) => callback(transaction));

    const response = await POST(makeRequest());

    expect(response.status).toBe(200);
    expect(paymentUpdate).not.toHaveBeenCalled();
    expect(transaction.entry.updateMany).not.toHaveBeenCalled();
  });

  it("rejects notifications with an invalid signature without querying the provider", async () => {
    jest.mocked(verifyMercadoPagoWebhook).mockReturnValue(false);

    const response = await POST(makeRequest());

    expect(response.status).toBe(401);
    expect(getMercadoPagoOrder).not.toHaveBeenCalled();
  });
});
