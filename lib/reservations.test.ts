import { db } from "@/lib/db";
import {
  cancelStripePaymentIntent,
  getStripePaymentIntent,
  refundStripePaymentIntent,
  stripePaymentMatches,
} from "@/lib/payments";
import { expirePendingReservations, getReservationDeadline } from "@/lib/reservations";

jest.mock("@/lib/db", () => ({
  db: {
    entry: { findMany: jest.fn() },
    payment: { updateMany: jest.fn() },
    $transaction: jest.fn(),
  },
}));
jest.mock("@/lib/payments", () => ({
  cancelStripePaymentIntent: jest.fn(),
  getStripePaymentIntent: jest.fn(),
  isStripeCreationPending: jest.fn((id) => id === "stripe:creating"),
  refundStripePaymentIntent: jest.fn(),
  stripePaymentMatches: jest.fn(),
}));

describe("raffle reservation deadline", () => {
  const createdAt = new Date("2026-01-01T12:00:00.000Z");

  it("caps the three-day payment window at the raffle end time", () => {
    expect(getReservationDeadline(createdAt, new Date("2026-01-03T12:00:00.000Z")))
      .toEqual(new Date("2026-01-03T12:00:00.000Z"));
  });

  it("allows the full three-day window when the raffle ends later or has no end date", () => {
    const threeDaysLater = new Date("2026-01-04T12:00:00.000Z");
    expect(getReservationDeadline(createdAt, new Date("2026-01-08T12:00:00.000Z"))).toEqual(threeDaysLater);
    expect(getReservationDeadline(createdAt, null)).toEqual(threeDaysLater);
  });
});

describe("expired raffle reservations", () => {
  const mockedDb = db as unknown as {
    entry: { findMany: jest.Mock };
    payment: { updateMany: jest.Mock };
    $transaction: jest.Mock;
  };
  const payment = {
    id: "payment-1",
    userId: "player-1",
    raffleId: "raffle-1",
    amountCents: 500,
    status: "PENDING",
    provider: "STRIPE",
    providerId: "pi_123",
    expiredAt: null,
  };
  const expiredEntry = {
    id: "entry-1",
    raffleId: "raffle-1",
    paymentId: "payment-1",
    userId: "player-1",
    status: "PENDING",
    expiresAt: new Date("2026-01-03T12:00:00.000Z"),
    paymentBatch: payment,
    payment: null,
  };
  const now = new Date("2026-01-04T00:00:00.000Z");
  const intent = {
    id: "pi_123", amount: 500, amountReceived: 0, currency: "brl",
    status: "requires_payment_method", clientSecret: null, paymentId: "payment-1",
    userId: "player-1", succeededAt: null,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockedDb.entry.findMany
      .mockResolvedValueOnce([expiredEntry])
      .mockResolvedValueOnce([{ id: "entry-1", expiresAt: expiredEntry.expiresAt, raffleId: "raffle-1", userId: "player-1" }]);
    jest.mocked(getStripePaymentIntent).mockResolvedValue(intent as never);
    jest.mocked(cancelStripePaymentIntent).mockResolvedValue({ ...intent, status: "canceled" } as never);
    jest.mocked(stripePaymentMatches).mockReturnValue(true);
  });

  it("releases a reservation only after Stripe confirms its intent is canceled", async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const deleteMany = jest.fn().mockResolvedValue({ count: 1 });
    mockedDb.$transaction.mockImplementation(async (callback) => callback({
      payment: { updateMany },
      entry: { deleteMany },
    }));

    await expect(expirePendingReservations(now)).resolves.toEqual({
      releasedEntries: 1, refundPending: 0, blockedPayments: 0,
    });

    expect(cancelStripePaymentIntent).toHaveBeenCalledWith("pi_123");
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { status: "FAILED", expiredAt: now } }));
    expect(deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["entry-1"] }, status: "PENDING" } });
  });

  it("refunds a payment that settled after its reservation deadline before freeing the number", async () => {
    jest.mocked(getStripePaymentIntent).mockResolvedValue({
      ...intent,
      status: "succeeded",
      amountReceived: 500,
      succeededAt: new Date("2026-01-03T12:00:01.000Z"),
    } as never);
    jest.mocked(refundStripePaymentIntent).mockResolvedValue({ id: "re_123", status: "succeeded" });
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const deleteMany = jest.fn().mockResolvedValue({ count: 1 });
    mockedDb.payment.updateMany.mockResolvedValue({ count: 1 });
    mockedDb.$transaction.mockImplementation(async (callback) => callback({
      payment: { updateMany },
      entry: { deleteMany },
    }));

    await expect(expirePendingReservations(now)).resolves.toEqual({
      releasedEntries: 1,
      refundPending: 0,
      blockedPayments: 0,
    });

    expect(refundStripePaymentIntent).toHaveBeenCalledWith("pi_123", "payment-1");
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: { status: "REFUNDED", expiredAt: now },
    }));
    expect(deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["entry-1"] }, status: "PENDING" } });
  });
});
