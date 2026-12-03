import { NextRequest } from "next/server";
import { POST } from "@/app/api/payments/webhook/route";
import { db } from "@/lib/db";
import { getStripePaymentIntent, stripePaymentMatches, verifyStripeWebhook } from "@/lib/payments";

jest.mock("@/lib/db", () => ({
  db: { payment: { findFirst: jest.fn() }, $transaction: jest.fn() },
}));
jest.mock("@/lib/payments", () => ({
  getStripePaymentIntent: jest.fn(),
  stripePaymentMatches: jest.fn(),
  verifyStripeWebhook: jest.fn(),
}));

describe("Stripe payment webhook", () => {
  const mockedDb = db as unknown as {
    payment: { findFirst: jest.Mock };
    $transaction: jest.Mock;
  };
  const intent = {
    id: "pi_123",
    amount: 500,
    amountReceived: 500,
    currency: "brl",
    status: "succeeded",
    clientSecret: null,
    paymentId: "payment-1",
    userId: "player-1",
  };
  const localPayment = {
    id: "payment-1",
    userId: "player-1",
    amountCents: 500,
    provider: "STRIPE",
    providerId: "pi_123",
    status: "PENDING",
    entryId: null,
    entries: [{ id: "entry-1", raffleId: "raffle-1" }, { id: "entry-2", raffleId: "raffle-1" }],
    entry: null,
    raffleId: "raffle-1",
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, "warn").mockImplementation(() => {});
    jest.spyOn(console, "error").mockImplementation(() => {});
    jest.mocked(verifyStripeWebhook).mockResolvedValue({
      id: "evt_1",
      type: "payment_intent.succeeded",
      data: { object: { id: "pi_123" } },
    } as never);
    jest.mocked(getStripePaymentIntent).mockResolvedValue(intent as never);
    jest.mocked(stripePaymentMatches).mockReturnValue(true);
    mockedDb.payment.findFirst.mockResolvedValue(localPayment);
  });

  function makeRequest(raw = '{"id":"evt_1"}') {
    return new NextRequest("https://gamerlucky.example/api/payments/webhook", {
      method: "POST",
      headers: { "content-type": "application/json", "stripe-signature": "t=1,v1=signed" },
      body: raw,
    });
  }

  it("uses the signed event as a trigger, retrieves Stripe state, and settles the entire batch", async () => {
    const paymentUpdateMany = jest.fn().mockResolvedValue({ count: 1 });
    const entryUpdateMany = jest.fn();
    mockedDb.$transaction.mockImplementation(async (callback) => callback({
      payment: { updateMany: paymentUpdateMany },
      entry: { updateMany: entryUpdateMany },
    }));

    const response = await POST(makeRequest());

    expect(response.status).toBe(200);
    expect(verifyStripeWebhook).toHaveBeenCalledWith('{"id":"evt_1"}', "t=1,v1=signed");
    expect(getStripePaymentIntent).toHaveBeenCalledWith("pi_123");
    expect(mockedDb.payment.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { provider: "STRIPE", providerId: "pi_123" },
    }));
    expect(paymentUpdateMany).toHaveBeenCalledWith({
      where: { id: "payment-1", provider: "STRIPE", providerId: "pi_123", status: "PENDING" },
      data: { status: "PAID" },
    });
    expect(entryUpdateMany).toHaveBeenCalledWith({
      where: { id: { in: ["entry-1", "entry-2"] }, status: "PENDING" },
      data: { status: "PAID" },
    });
  });

  it("rejects invalid webhook signatures without making provider or database calls", async () => {
    jest.mocked(verifyStripeWebhook).mockRejectedValue(new Error("STRIPE_WEBHOOK_SIGNATURE_INVALID"));
    const response = await POST(makeRequest());
    expect(response.status).toBe(400);
    expect(getStripePaymentIntent).not.toHaveBeenCalled();
    expect(mockedDb.payment.findFirst).not.toHaveBeenCalled();
  });

  it("does not settle when the retrieved PaymentIntent does not match local amount or owner", async () => {
    jest.mocked(stripePaymentMatches).mockReturnValue(false);
    const response = await POST(makeRequest());
    expect(response.status).toBe(200);
    expect(mockedDb.$transaction).not.toHaveBeenCalled();
  });

  it("handles duplicate success events idempotently", async () => {
    const paymentUpdateMany = jest.fn().mockResolvedValue({ count: 0 });
    const entryUpdateMany = jest.fn();
    mockedDb.$transaction.mockImplementation(async (callback) => callback({
      payment: { updateMany: paymentUpdateMany },
      entry: { updateMany: entryUpdateMany },
    }));
    const response = await POST(makeRequest());
    expect(response.status).toBe(200);
    expect(entryUpdateMany).not.toHaveBeenCalled();
  });

  it("does not confirm a client-reported success or a payment_failed event", async () => {
    jest.mocked(verifyStripeWebhook).mockResolvedValue({
      id: "evt_failed",
      type: "payment_intent.payment_failed",
      data: { object: { id: "pi_123" } },
    } as never);
    const response = await POST(makeRequest());
    expect(response.status).toBe(200);
    expect(getStripePaymentIntent).not.toHaveBeenCalled();
    expect(mockedDb.$transaction).not.toHaveBeenCalled();
  });

  it("releases entries only after Stripe reports a canceled PaymentIntent", async () => {
    jest.mocked(verifyStripeWebhook).mockResolvedValue({
      id: "evt_canceled",
      type: "payment_intent.canceled",
      data: { object: { id: "pi_123" } },
    } as never);
    jest.mocked(getStripePaymentIntent).mockResolvedValue({ ...intent, status: "canceled" } as never);
    const paymentUpdateMany = jest.fn().mockResolvedValue({ count: 1 });
    const entryDeleteMany = jest.fn();
    mockedDb.$transaction.mockImplementation(async (callback) => callback({
      raffle: { findUnique: jest.fn().mockResolvedValue({ status: "OPEN" }) },
      payment: { updateMany: paymentUpdateMany },
      entry: { deleteMany: entryDeleteMany },
    }));
    const response = await POST(makeRequest());
    expect(response.status).toBe(200);
    expect(paymentUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: { status: "FAILED", entryId: null },
    }));
    expect(entryDeleteMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ OR: [{ paymentId: "payment-1" }] }),
    }));
  });

  it("releases an entire paid batch only after Stripe confirms a complete refund", async () => {
    jest.mocked(verifyStripeWebhook).mockResolvedValue({
      id: "evt_refunded",
      type: "charge.refunded",
      data: { object: {
        id: "ch_123", refunded: true, amount: 500, amount_refunded: 500, payment_intent: "pi_123",
      } },
    } as never);
    const paymentUpdateMany = jest.fn().mockResolvedValue({ count: 1 });
    const entryDeleteMany = jest.fn();
    mockedDb.$transaction.mockImplementation(async (callback) => callback({
      raffle: { findUnique: jest.fn().mockResolvedValue({ status: "OPEN" }) },
      payment: { updateMany: paymentUpdateMany },
      entry: { deleteMany: entryDeleteMany },
    }));

    const response = await POST(makeRequest());

    expect(response.status).toBe(200);
    expect(mockedDb.payment.findFirst).toHaveBeenCalledWith({
      where: { provider: "STRIPE", providerId: "pi_123" },
      include: { entries: { select: { raffleId: true } }, entry: { select: { raffleId: true } } },
    });
    expect(paymentUpdateMany).toHaveBeenCalledWith({
      where: { id: "payment-1", status: { in: ["PAID", "REFUND_PENDING"] } },
      data: { status: "REFUNDED" },
    });
    expect(entryDeleteMany).toHaveBeenCalledWith({
      where: { paymentId: "payment-1", status: "PAID" },
    });
  });

  it("does not release entries when the refund settlement loses a concurrent state change", async () => {
    jest.mocked(verifyStripeWebhook).mockResolvedValue({
      id: "evt_refunded_duplicate",
      type: "charge.refunded",
      data: { object: {
        id: "ch_123", refunded: true, amount: 500, amount_refunded: 500, payment_intent: "pi_123",
      } },
    } as never);
    const entryDeleteMany = jest.fn();
    mockedDb.$transaction.mockImplementation(async (callback) => callback({
      raffle: { findUnique: jest.fn().mockResolvedValue({ status: "OPEN" }) },
      payment: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
      entry: { deleteMany: entryDeleteMany },
    }));

    const response = await POST(makeRequest());

    expect(response.status).toBe(200);
    expect(entryDeleteMany).not.toHaveBeenCalled();
  });
});
