import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/payments/webhook/route";
import { db } from "@/lib/db";

jest.mock("@/lib/db", () => ({ db: { $transaction: jest.fn() } }));

describe("AbacatePay batch payment webhook", () => {
  const originalEnv = process.env;
  const mockedDb = db as unknown as { $transaction: jest.Mock };

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = {
      ...originalEnv,
      ABACATEPAY_WEBHOOK_SECRET: "webhook-secret-for-tests",
      ABACATEPAY_WEBHOOK_PUBLIC_KEY: "test-signing-key",
    };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it("confirms every entry connected to one payment when the trusted webhook completes", async () => {
    const rawBody = JSON.stringify({
      event: "transparent.completed",
      data: { transparent: { externalId: "payment-1" } },
    });
    const signature = createHmac("sha256", "test-signing-key").update(rawBody).digest("base64");
    const paymentUpdate = jest.fn();
    const entryUpdateMany = jest.fn();
    const transaction = {
      payment: {
        findUnique: jest.fn().mockResolvedValue({
          id: "payment-1",
          status: "PENDING",
          entries: [{ id: "entry-1" }, { id: "entry-2" }, { id: "entry-3" }],
          entry: null,
        }),
        update: paymentUpdate,
      },
      entry: { updateMany: entryUpdateMany },
    };
    mockedDb.$transaction.mockImplementation(async (callback) => callback(transaction));
    const request = new NextRequest("http://localhost/api/payments/webhook", {
      method: "POST",
      headers: {
        "x-webhook-secret": "webhook-secret-for-tests",
        "x-webhook-signature": signature,
      },
      body: rawBody,
    });

    const response = await POST(request);

    expect(response.status).toBe(200);
    expect(paymentUpdate).toHaveBeenCalledWith({ where: { id: "payment-1" }, data: { status: "PAID" } });
    expect(entryUpdateMany).toHaveBeenCalledWith({
      where: { id: { in: ["entry-1", "entry-2", "entry-3"] } },
      data: { status: "PAID" },
    });
  });
});
