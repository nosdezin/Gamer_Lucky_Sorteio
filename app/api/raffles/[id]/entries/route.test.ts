import { NextRequest } from "next/server";
import { POST } from "@/app/api/raffles/[id]/entries/route";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  createLivePixPayment,
  getLivePixReadiness,
  isLivePixConfigured,
} from "@/lib/payments";
import { Prisma } from "@prisma/client";

jest.mock("@/lib/auth", () => ({ requireUser: jest.fn() }));
jest.mock("@/lib/db", () => ({
  db: {
    raffle: { findUnique: jest.fn() },
    user: { findUnique: jest.fn() },
    payment: { updateMany: jest.fn() },
    $transaction: jest.fn(),
  },
}));
jest.mock("@/lib/payments", () => ({
  LIVEPIX_PAYMENT_CREATING: "livepix:creating",
  LivePixApiError: class LivePixApiError extends Error {
    constructor(readonly operation: string, readonly status: number) { super(`LIVEPIX_PROVIDER_ERROR_${status}`); }
  },
  createLivePixPayment: jest.fn(),
  getLivePixReadiness: jest.fn(),
  isLivePixConfigured: jest.fn(),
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
    jest.mocked(isLivePixConfigured).mockReturnValue(true);
    jest.mocked(getLivePixReadiness).mockReturnValue({ ready: true, missingEnvironmentVariables: [] });
    mockedDb.raffle.findUnique.mockResolvedValue({
      id: "raffle-id",
      status: "OPEN",
      entryLimit: 20,
      priceCents: 250,
      title: "Game giveaway",
    });
    mockedDb.user.findUnique.mockResolvedValue({
      profileCompleted: true,
      instagramHandle: "@player",
      xHandle: null,
    });
  });

  it("reserves selected numbers together and charges their server-calculated total", async () => {
    const transaction = {
      raffle: { findUnique: jest.fn().mockResolvedValue({
        id: "raffle-id", status: "OPEN", entryLimit: 20, priceCents: 250, title: "Game giveaway",
      }) },
      payment: { create: jest.fn().mockResolvedValue({ id: "payment-id" }) },
      entry: { createMany: jest.fn().mockResolvedValue({ count: 2 }) },
    };
    mockedDb.$transaction.mockImplementation(async (callback) => callback(transaction));
    jest.mocked(createLivePixPayment).mockResolvedValue({
      providerId: "livepix-reference",
      pixPayload: "https://checkout.livepix.gg/session",
      qrCodeDataUrl: "data:image/png;base64,abc",
    });
    mockedDb.payment.updateMany.mockResolvedValue({ count: 1 });

    const response = await POST(request({ numbers: [8, 3], amountCents: 1 }), { params: Promise.resolve({ id: "raffle-id" }) });
    const body = await response.json();

    expect(response.status).toBe(201);
    expect(body.numbers).toEqual([3, 8]);
    expect(body.paymentId).toBe("payment-id");
    expect(transaction.payment.create).toHaveBeenCalledWith({
      data: {
        amountCents: 500,
        userId: "player-id",
        provider: "LIVEPIX",
        providerId: "livepix:creating",
      },
    });
    expect(transaction.entry.createMany).toHaveBeenCalledWith({
      data: [
        { raffleId: "raffle-id", userId: "player-id", number: 3, paymentId: "payment-id", status: "PENDING" },
        { raffleId: "raffle-id", userId: "player-id", number: 8, paymentId: "payment-id", status: "PENDING" },
      ],
    });
    expect(createLivePixPayment).toHaveBeenCalledWith({ paymentId: "payment-id", amountCents: 500 });
    expect(mockedDb.payment.updateMany).toHaveBeenCalledWith({
      where: { id: "payment-id", status: "PENDING", providerId: "livepix:creating" },
      data: {
        providerId: "livepix-reference",
        pixPayload: "https://checkout.livepix.gg/session",
        qrCodeDataUrl: "data:image/png;base64,abc",
      },
    });
  });

  it("retains a reservation and refuses duplicate attempts after an ambiguous provider failure", async () => {
    const transaction = {
      raffle: { findUnique: jest.fn().mockResolvedValue({
        id: "raffle-id", status: "OPEN", entryLimit: 20, priceCents: 250, title: "Game giveaway",
      }) },
      payment: { create: jest.fn().mockResolvedValue({ id: "payment-id" }) },
      entry: { createMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    mockedDb.$transaction.mockImplementation(async (callback) => callback(transaction));
    jest.mocked(createLivePixPayment).mockRejectedValue(new Error("network timeout"));

    const response = await POST(request({ number: 5 }), { params: Promise.resolve({ id: "raffle-id" }) });
    const body = await response.json();

    expect(response.status).toBe(502);
    expect(body.paymentId).toBe("payment-id");
    expect(body.error).toContain("evitar uma cobrança duplicada");
    expect(transaction.entry.createMany).toHaveBeenCalled();
    expect(mockedDb.payment.updateMany).not.toHaveBeenCalled();
  });

  it("rejects duplicate selected numbers before reserving entries", async () => {
    const response = await POST(request({ numbers: [4, 4] }), { params: Promise.resolve({ id: "raffle-id" }) });
    expect(response.status).toBe(400);
    expect(mockedDb.$transaction).not.toHaveBeenCalled();
  });

  it("reports missing environment names without reserving or revealing secret values", async () => {
    jest.mocked(isLivePixConfigured).mockReturnValue(false);
    jest.mocked(getLivePixReadiness).mockReturnValue({
      ready: false,
      missingEnvironmentVariables: ["LIVEPIX_CLIENT_SECRET"],
    });

    const response = await POST(request({ numbers: [5] }), { params: Promise.resolve({ id: "raffle-id" }) });
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(body.missingEnvironmentVariables).toEqual(["LIVEPIX_CLIENT_SECRET"]);
    expect(body.error).toContain("LIVEPIX_CLIENT_SECRET");
    expect(JSON.stringify(body)).not.toContain("test-secret");
    expect(mockedDb.$transaction).not.toHaveBeenCalled();
  });

  it("returns a conflict if another participant claims a selected number first", async () => {
    const transaction = {
      raffle: { findUnique: jest.fn().mockResolvedValue({
        id: "raffle-id", status: "OPEN", entryLimit: 20, priceCents: 250, title: "Game giveaway",
      }) },
      payment: { create: jest.fn().mockResolvedValue({ id: "payment-id" }) },
      entry: { createMany: jest.fn().mockRejectedValue(new Prisma.PrismaClientKnownRequestError("Unique", {
        code: "P2002",
        clientVersion: "test",
      })) },
    };
    mockedDb.$transaction.mockImplementation(async (callback) => callback(transaction));

    const response = await POST(request({ numbers: [5, 6] }), { params: Promise.resolve({ id: "raffle-id" }) });

    expect(response.status).toBe(409);
    expect(createLivePixPayment).not.toHaveBeenCalled();
  });
});
