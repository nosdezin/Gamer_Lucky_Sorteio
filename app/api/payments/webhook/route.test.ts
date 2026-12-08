import { NextRequest } from "next/server";
import { POST } from "@/app/api/payments/webhook/route";
import { db } from "@/lib/db";
import { verifySyncPayWebhook } from "@/lib/payments";

jest.mock("@/lib/db", () => ({
  db: { payment: { findFirst: jest.fn() }, $transaction: jest.fn() },
}));
jest.mock("@/lib/payments", () => ({ verifySyncPayWebhook: jest.fn() }));

describe("SyncPay payment webhook", () => {
  const mockedDb = db as unknown as {
    payment: { findFirst: jest.Mock };
    $transaction: jest.Mock;
  };
  const payment = {
    id: "payment-1",
    amountCents: 500,
    provider: "SYNCPAY",
    providerId: "syncpay-transaction-1",
    status: "PENDING",
    entries: [{ id: "entry-1", status: "PENDING" }, { id: "entry-2", status: "PENDING" }],
    entry: null,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, "warn").mockImplementation(() => {});
    jest.spyOn(console, "error").mockImplementation(() => {});
    mockedDb.payment.findFirst.mockResolvedValue(payment);
    jest.mocked(verifySyncPayWebhook).mockReturnValue({
      event: "transaction.updated",
      event_id: "evt_1",
      transaction: {
        reference_id: "syncpay-transaction-1",
        status: "completed",
        payment_method: "pix",
        amount: 5,
        currency: "BRL",
      },
    });
  });

  function makeRequest(raw = '{"event":"transaction.updated","event_id":"evt_1"}') {
    return new NextRequest("https://gamerlucky.example/api/payments/webhook", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-syncpay-signature": "t=1760000000,v1=signed",
        "x-syncpay-event": "transaction.updated",
      },
      body: raw,
    });
  }

  it("settles the entire payment batch only after a signed completed event", async () => {
    const paymentUpdateMany = jest.fn().mockResolvedValue({ count: 1 });
    const entryUpdateMany = jest.fn();
    mockedDb.$transaction.mockImplementation(async (callback) => callback({
      payment: { updateMany: paymentUpdateMany },
      entry: { updateMany: entryUpdateMany },
    }));

    const response = await POST(makeRequest());
    expect(response.status).toBe(200);
    expect(verifySyncPayWebhook).toHaveBeenCalledWith(
      '{"event":"transaction.updated","event_id":"evt_1"}',
      "t=1760000000,v1=signed",
      "transaction.updated",
    );
    expect(mockedDb.payment.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { provider: "SYNCPAY", providerId: "syncpay-transaction-1" },
    }));
    expect(paymentUpdateMany).toHaveBeenCalledWith({
      where: {
        id: "payment-1",
        provider: "SYNCPAY",
        providerId: "syncpay-transaction-1",
        status: "PENDING",
      },
      data: { status: "PAID" },
    });
    expect(entryUpdateMany).toHaveBeenCalledWith({
      where: { id: { in: ["entry-1", "entry-2"] }, status: "PENDING" },
      data: { status: "PAID" },
    });
  });

  it("rejects invalid signatures without querying payments", async () => {
    jest.mocked(verifySyncPayWebhook).mockImplementation(() => {
      throw new Error("SYNCPAY_WEBHOOK_SIGNATURE_INVALID");
    });

    const response = await POST(makeRequest());

    expect(response.status).toBe(400);
    expect(mockedDb.payment.findFirst).not.toHaveBeenCalled();
  });

  it("releases paid entries only after the refund webhook confirms completion", async () => {
    jest.mocked(verifySyncPayWebhook).mockReturnValue({
      event: "refund.completed",
      event_id: "evt_refund",
      data: { code: "rfd_123abc", status: "completed", transaction: { reference_id: "syncpay-transaction-1" } },
    });
    mockedDb.payment.findFirst.mockResolvedValue({
      ...payment,
      providerRefundId: "rfd_123abc",
      status: "REFUND_PENDING",
    });
    const paymentUpdateMany = jest.fn().mockResolvedValue({ count: 1 });
    const entryDeleteMany = jest.fn();
    mockedDb.$transaction.mockImplementation(async (callback) => callback({
      payment: { updateMany: paymentUpdateMany },
      entry: { deleteMany: entryDeleteMany },
    }));

    const response = await POST(makeRequest('{"event":"refund.completed","event_id":"evt_refund"}'));

    expect(response.status).toBe(200);
    expect(paymentUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: { status: "REFUNDED", providerRefundId: "rfd_123abc" },
    }));
    expect(entryDeleteMany).toHaveBeenCalledWith({
      where: { id: { in: ["entry-1", "entry-2"] }, status: "PAID" },
    });
  });
});
