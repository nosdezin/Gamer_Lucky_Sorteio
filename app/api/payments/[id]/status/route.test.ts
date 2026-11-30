import { NextRequest } from "next/server";
import { GET } from "@/app/api/payments/[id]/status/route";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";

jest.mock("@/lib/auth", () => ({ requireUser: jest.fn() }));
jest.mock("@/lib/db", () => ({ db: { payment: { findUnique: jest.fn() } } }));

describe("GET /api/payments/[id]/status", () => {
  const payment = db.payment as unknown as { findUnique: jest.Mock };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(requireUser).mockResolvedValue({ id: "player-1" } as never);
  });

  it("returns the confirmed status only to a participant who owns an entry", async () => {
    payment.findUnique.mockResolvedValue({
      status: "PAID",
      entries: [{ userId: "player-1" }],
      entry: null,
    });

    const response = await GET(
      new NextRequest("https://example.test/api/payments/payment-1/status"),
      { params: Promise.resolve({ id: "payment-1" }) },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ status: "PAID" });
  });

  it("does not reveal a payment status to another user", async () => {
    payment.findUnique.mockResolvedValue({
      status: "PAID",
      entries: [{ userId: "someone-else" }],
      entry: null,
    });

    const response = await GET(
      new NextRequest("https://example.test/api/payments/payment-1/status"),
      { params: Promise.resolve({ id: "payment-1" }) },
    );

    expect(response.status).toBe(404);
  });
});
