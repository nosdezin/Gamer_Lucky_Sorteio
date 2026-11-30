import { NextRequest } from "next/server";
import { POST } from "@/app/api/raffles/[id]/entries/route";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { createAbacatePayCharge, isAbacatePayConfigured } from "@/lib/payments";
import { Prisma } from "@prisma/client";

jest.mock("@/lib/auth", () => ({ requireUser: jest.fn() }));
jest.mock("@/lib/db", () => ({
  db: {
    raffle: { findUnique: jest.fn() },
    user: { findUnique: jest.fn() },
    payment: { update: jest.fn() },
    $transaction: jest.fn(),
  },
}));
jest.mock("@/lib/payments", () => ({
  createAbacatePayCharge: jest.fn(),
  isAbacatePayConfigured: jest.fn(),
}));

const mockedDb = db as unknown as {
  raffle: { findUnique: jest.Mock };
  user: { findUnique: jest.Mock };
  payment: { update: jest.Mock };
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
    jest.mocked(requireUser).mockResolvedValue({ id: "player-id", role: "USER" } as never);
    jest.mocked(isAbacatePayConfigured).mockReturnValue(true);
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

  it("reserves selected numbers together and charges the total calculated from server prices", async () => {
    const transaction = {
      raffle: { findUnique: jest.fn().mockResolvedValue({
        id: "raffle-id", status: "OPEN", entryLimit: 20, priceCents: 250, title: "Game giveaway",
      }) },
      payment: { create: jest.fn().mockResolvedValue({ id: "payment-id" }) },
      entry: { createMany: jest.fn().mockResolvedValue({ count: 2 }) },
    };
    mockedDb.$transaction.mockImplementation(async (callback) => callback(transaction));
    jest.mocked(createAbacatePayCharge).mockResolvedValue({
      providerId: "provider-id",
      pixPayload: "pix-copy-paste",
      qrCodeDataUrl: "data:image/png;base64,abc",
    });
    mockedDb.payment.update.mockResolvedValue({});

    const response = await POST(request({ numbers: [8, 3], amountCents: 1 }), { params: Promise.resolve({ id: "raffle-id" }) });
    const body = await response.json();

    expect(response.status).toBe(201);
    expect(body.numbers).toEqual([3, 8]);
    expect(body.paymentId).toBe("payment-id");
    expect(transaction.payment.create).toHaveBeenCalledWith({ data: { amountCents: 500 } });
    expect(transaction.entry.createMany).toHaveBeenCalledWith({
      data: [
        { raffleId: "raffle-id", userId: "player-id", number: 3, paymentId: "payment-id", status: "PENDING" },
        { raffleId: "raffle-id", userId: "player-id", number: 8, paymentId: "payment-id", status: "PENDING" },
      ],
    });
    expect(createAbacatePayCharge).toHaveBeenCalledWith(expect.objectContaining({
      paymentId: "payment-id",
      amountCents: 500,
      description: "Game giveaway - números 3, 8",
    }));
  });

  it("keeps a legacy single-number request compatible and releases reservations on provider failure", async () => {
    const transaction = {
      raffle: { findUnique: jest.fn().mockResolvedValue({
        id: "raffle-id", status: "OPEN", entryLimit: 20, priceCents: 250, title: "Game giveaway",
      }) },
      payment: {
        create: jest.fn().mockResolvedValue({ id: "payment-id" }),
        delete: jest.fn().mockResolvedValue({}),
      },
      entry: {
        createMany: jest.fn().mockResolvedValue({ count: 1 }),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    mockedDb.$transaction.mockImplementation(async (callback) => callback(transaction));
    jest.mocked(createAbacatePayCharge).mockRejectedValue(new Error("provider unavailable"));

    const response = await POST(request({ number: 5 }), { params: Promise.resolve({ id: "raffle-id" }) });

    expect(response.status).toBe(502);
    expect(transaction.entry.deleteMany).toHaveBeenCalledWith({ where: { paymentId: "payment-id" } });
    expect(transaction.payment.delete).toHaveBeenCalledWith({ where: { id: "payment-id" } });
  });

  it("rejects duplicate selected numbers before reserving any entries", async () => {
    const response = await POST(request({ numbers: [4, 4] }), { params: Promise.resolve({ id: "raffle-id" }) });
    expect(response.status).toBe(400);
    expect(mockedDb.$transaction).not.toHaveBeenCalled();
  });

  it("returns a conflict when a concurrent reservation wins the unique raffle-number constraint", async () => {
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
    expect(createAbacatePayCharge).not.toHaveBeenCalled();
  });
});
