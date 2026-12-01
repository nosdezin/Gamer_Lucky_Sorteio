import { NextRequest } from "next/server";
import { POST } from "@/app/api/payments/webhook/route";
import { db } from "@/lib/db";
import { getLivePixAccountId, getLivePixPayment, livePixPaymentMatches, parseLivePixPaymentEvent } from "@/lib/payments";

jest.mock("@/lib/db", () => ({ db: { payment: { findFirst: jest.fn() }, $transaction: jest.fn() } }));
jest.mock("@/lib/payments", () => ({
  getLivePixAccountId: jest.fn(),
  getLivePixPayment: jest.fn(),
  livePixPaymentMatches: jest.fn(),
  parseLivePixPaymentEvent: jest.fn(),
}));

describe("LivePix payment webhook", () => {
  const mockedDb = db as unknown as { payment: { findFirst: jest.Mock }; $transaction: jest.Mock };
  const originalClientId = process.env.LIVEPIX_CLIENT_ID;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.LIVEPIX_CLIENT_ID = "app-client-id";
    jest.mocked(parseLivePixPaymentEvent).mockReturnValue({
      userId: "livepix-user-id",
      clientId: "app-client-id",
      paymentId: "provider-payment-id",
      reference: "livepix-reference",
    });
    jest.mocked(getLivePixAccountId).mockResolvedValue("livepix-user-id");
    jest.mocked(getLivePixPayment).mockResolvedValue({
      id: "provider-payment-id",
      reference: "livepix-reference",
      amount: 500,
      currency: "BRL",
    });
    jest.mocked(livePixPaymentMatches).mockReturnValue(true);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (originalClientId === undefined) delete process.env.LIVEPIX_CLIENT_ID;
    else process.env.LIVEPIX_CLIENT_ID = originalClientId;
  });

  function makeRequest(body: unknown = { event: "new" }) {
    return new NextRequest("https://gamerlucky.example/api/payments/webhook", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  it("uses the callback only as a trigger and verifies the payment with LivePix before confirming the batch", async () => {
    mockedDb.payment.findFirst.mockResolvedValue({
      id: "local-payment-id",
      amountCents: 500,
      provider: "LIVEPIX",
      providerId: "livepix-reference",
      status: "PENDING",
      entries: [{ id: "entry-1" }, { id: "entry-2" }],
      entry: null,
    });
    const paymentUpdateMany = jest.fn().mockResolvedValue({ count: 1 });
    const entryUpdateMany = jest.fn();
    mockedDb.$transaction.mockImplementation(async (callback) => callback({
      payment: { updateMany: paymentUpdateMany },
      entry: { updateMany: entryUpdateMany },
    }));

    const response = await POST(makeRequest());

    expect(response.status).toBe(200);
    expect(getLivePixAccountId).toHaveBeenCalled();
    expect(getLivePixPayment).toHaveBeenCalledWith("provider-payment-id");
    expect(mockedDb.payment.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { provider: "LIVEPIX", providerId: "livepix-reference" },
    }));
    expect(livePixPaymentMatches).toHaveBeenCalledWith(
      { id: "provider-payment-id", reference: "livepix-reference", amount: 500, currency: "BRL" },
      "livepix-reference",
      500,
    );
    expect(paymentUpdateMany).toHaveBeenCalledWith({
      where: { id: "local-payment-id", provider: "LIVEPIX", providerId: "livepix-reference", status: "PENDING" },
      data: { status: "PAID" },
    });
    expect(entryUpdateMany).toHaveBeenCalledWith({
      where: { id: { in: ["entry-1", "entry-2"] }, status: "PENDING" },
      data: { status: "PAID" },
    });
  });

  it("rejects a callback from a different LivePix application before querying payment data", async () => {
    jest.mocked(parseLivePixPaymentEvent).mockReturnValue({
      userId: "livepix-user-id",
      clientId: "other-client",
      paymentId: "provider-payment-id",
      reference: "livepix-reference",
    });

    const response = await POST(makeRequest());

    expect(response.status).toBe(401);
    expect(getLivePixPayment).not.toHaveBeenCalled();
    expect(mockedDb.$transaction).not.toHaveBeenCalled();
  });

  it("does not settle a payment when the provider amount does not match the stored total", async () => {
    mockedDb.payment.findFirst.mockResolvedValue({
      id: "local-payment-id",
      amountCents: 500,
      provider: "LIVEPIX",
      providerId: "livepix-reference",
      status: "PENDING",
      entries: [{ id: "entry-1" }],
      entry: null,
    });
    jest.mocked(livePixPaymentMatches).mockReturnValue(false);

    const response = await POST(makeRequest());

    expect(response.status).toBe(200);
    expect(mockedDb.$transaction).not.toHaveBeenCalled();
  });
});
