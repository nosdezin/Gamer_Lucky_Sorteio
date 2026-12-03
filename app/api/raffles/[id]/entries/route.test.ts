import { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { POST } from "@/app/api/raffles/[id]/entries/route";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  createStripePaymentIntent,
  getStripeReadiness,
  isStripeConfigured,
} from "@/lib/payments";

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
  STRIPE_PAYMENT_CREATING: "stripe:creating",
  StripePaymentError: class StripePaymentError extends Error {
    constructor(readonly operation: string, readonly statusCode: number | null) { super(`STRIPE_PROVIDER_ERROR_${statusCode}`); }
  },
  createStripePaymentIntent: jest.fn(),
  getStripeReadiness: jest.fn(),
  isStripeConfigured: jest.fn(),
}));

const mockedDb = db as unknown as {
  raffle: { findUnique: jest.Mock };
  user: { findUnique: jest.Mock };
  payment: { updateMany: jest.Mock };
  $transaction: jest.Mock;
};

function request(body: unknown) {
  return new NextRequest("http://localhost/api/raffles/raffle-id/entries", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/raffles/[id]/entries", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, "error").mockImplementation(() => {});
    jest.mocked(requireUser).mockResolvedValue({ id: "player-id", email: "player@example.com", role: "USER" } as never);
    jest.mocked(isStripeConfigured).mockReturnValue(true);
    jest.mocked(getStripeReadiness).mockReturnValue({ ready: true, missingEnvironmentVariables: [] });
    mockedDb.raffle.findUnique.mockResolvedValue({
      id: "raffle-id", status: "OPEN", entryLimit: 20, priceCents: 250, title: "Game giveaway",
    });
    mockedDb.user.findUnique.mockResolvedValue({
      profileCompleted: true, instagramHandle: "@player", xHandle: null,
    });
  });

  it("reserves selected numbers together and creates a server-priced Stripe intent", async () => {
    const transaction = {
      raffle: { findUnique: jest.fn().mockResolvedValue({
        id: "raffle-id", status: "OPEN", entryLimit: 20, priceCents: 250, title: "Game giveaway",
      }) },
      payment: { create: jest.fn().mockResolvedValue({ id: "payment-id" }) },
      entry: { count: jest.fn().mockResolvedValue(0), createMany: jest.fn().mockResolvedValue({ count: 2 }) },
    };
    mockedDb.$transaction.mockImplementation(async (callback) => callback(transaction));
    jest.mocked(createStripePaymentIntent).mockResolvedValue({
      providerId: "pi_123",
      clientSecret: "pi_123_secret_client",
    });
    mockedDb.payment.updateMany.mockResolvedValue({ count: 1 });

    const response = await POST(request({ numbers: [8, 3], amountCents: 1 }), { params: Promise.resolve({ id: "raffle-id" }) });
    const body = await response.json();

    expect(response.status).toBe(201);
    expect(body.numbers).toEqual([3, 8]);
    expect(body.paymentId).toBe("payment-id");
    expect(transaction.payment.create).toHaveBeenCalledWith({
      data: { amountCents: 500, userId: "player-id", raffleId: "raffle-id", provider: "STRIPE", providerId: "stripe:creating" },
    });
    expect(createStripePaymentIntent).toHaveBeenCalledWith({
      paymentId: "payment-id", userId: "player-id", amountCents: 500,
    });
    expect(mockedDb.payment.updateMany).toHaveBeenCalledWith({
      where: { id: "payment-id", status: "PENDING", provider: "STRIPE", providerId: "stripe:creating" },
      data: { providerId: "pi_123" },
    });
  });

  it("retains a reservation after an ambiguous provider failure so retry uses the same idempotency key", async () => {
    const transaction = {
      raffle: { findUnique: jest.fn().mockResolvedValue({
        id: "raffle-id", status: "OPEN", entryLimit: 20, priceCents: 250, title: "Game giveaway",
      }) },
      payment: { create: jest.fn().mockResolvedValue({ id: "payment-id" }) },
      entry: { count: jest.fn().mockResolvedValue(0), createMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    mockedDb.$transaction.mockImplementation(async (callback) => callback(transaction));
    jest.mocked(createStripePaymentIntent).mockRejectedValue(new Error("network timeout"));

    const response = await POST(request({ number: 5 }), { params: Promise.resolve({ id: "raffle-id" }) });
    const body = await response.json();

    expect(response.status).toBe(502);
    expect(body.paymentId).toBe("payment-id");
    expect(body.error).toContain("mesmo checkout");
    expect(mockedDb.payment.updateMany).not.toHaveBeenCalled();
  });

  it("does not reserve numbers when Stripe environment variables are missing", async () => {
    jest.mocked(isStripeConfigured).mockReturnValue(false);
    jest.mocked(getStripeReadiness).mockReturnValue({
      ready: false,
      missingEnvironmentVariables: ["STRIPE_WEBHOOK_SECRET"],
    });
    const response = await POST(request({ numbers: [5] }), { params: Promise.resolve({ id: "raffle-id" }) });
    const body = await response.json();
    expect(response.status).toBe(503);
    expect(body.missingEnvironmentVariables).toEqual(["STRIPE_WEBHOOK_SECRET"]);
    expect(mockedDb.$transaction).not.toHaveBeenCalled();
    expect(createStripePaymentIntent).not.toHaveBeenCalled();
  });

  it("rejects duplicate selected numbers before reserving entries", async () => {
    const response = await POST(request({ numbers: [4, 4] }), { params: Promise.resolve({ id: "raffle-id" }) });
    expect(response.status).toBe(400);
    expect(mockedDb.$transaction).not.toHaveBeenCalled();
  });

  it("returns a conflict if another participant claims a selected number first", async () => {
    const transaction = {
      raffle: { findUnique: jest.fn().mockResolvedValue({
        id: "raffle-id", status: "OPEN", entryLimit: 20, priceCents: 250, title: "Game giveaway",
      }) },
      payment: { create: jest.fn().mockResolvedValue({ id: "payment-id" }) },
      entry: { count: jest.fn().mockResolvedValue(0), createMany: jest.fn().mockRejectedValue(new Prisma.PrismaClientKnownRequestError("Unique", {
        code: "P2002", clientVersion: "test",
      })) },
    };
    mockedDb.$transaction.mockImplementation(async (callback) => callback(transaction));
    const response = await POST(request({ numbers: [5, 6] }), { params: Promise.resolve({ id: "raffle-id" }) });
    expect(response.status).toBe(409);
    expect(createStripePaymentIntent).not.toHaveBeenCalled();
  });

  it("enforces the 35-number limit inside the reservation transaction", async () => {
    const transaction = {
      raffle: { findUnique: jest.fn().mockResolvedValue({
        id: "raffle-id", status: "OPEN", entryLimit: 50, priceCents: 250, title: "Game giveaway",
      }) },
      entry: { count: jest.fn().mockResolvedValue(34), createMany: jest.fn() },
      payment: { create: jest.fn() },
    };
    mockedDb.$transaction.mockImplementation(async (callback) => callback(transaction));

    const response = await POST(request({ numbers: [5, 6] }), { params: Promise.resolve({ id: "raffle-id" }) });
    expect(response.status).toBe(409);
    expect((await response.json()).error).toContain("no máximo 35");
    expect(transaction.payment.create).not.toHaveBeenCalled();
    expect(transaction.entry.createMany).not.toHaveBeenCalled();
    expect(createStripePaymentIntent).not.toHaveBeenCalled();
  });
});
