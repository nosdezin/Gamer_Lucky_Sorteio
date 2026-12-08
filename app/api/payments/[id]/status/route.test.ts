import { NextRequest } from "next/server";
import { GET } from "@/app/api/payments/[id]/status/route";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";

jest.mock("@/lib/auth", () => ({ requireUser: jest.fn() }));
jest.mock("@/lib/db", () => ({ db: { payment: { findUnique: jest.fn() } } }));

describe("GET /api/payments/[id]/status", () => {
  const paymentModel = db.payment as unknown as { findUnique: jest.Mock };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(requireUser).mockResolvedValue({ id: "player-1" } as never);
  });

  function request() {
    return GET(
      new NextRequest("https://example.test/api/payments/payment-1/status"),
      { params: Promise.resolve({ id: "payment-1" }) },
    );
  }

  it("returns payment status and Pix code only to the owner", async () => {
    paymentModel.findUnique.mockResolvedValue({
      status: "PENDING",
      provider: "SYNCPAY",
      pixCode: "pix-copy-code",
      userId: "player-1",
      entries: [{ id: "entry-1", userId: "player-1" }],
      entry: null,
    });

    const response = await request();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ status: "PENDING", pixCode: "pix-copy-code" });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("does not reveal a payment status to another user", async () => {
    paymentModel.findUnique.mockResolvedValue({
      status: "PAID",
      userId: "player-1",
      entries: [{ id: "entry-1", userId: "someone-else" }],
      entry: null,
    });

    const response = await request();
    expect(response.status).toBe(404);
  });
});
