import { createHmac } from "node:crypto";
import {
  cancelMercadoPagoOrder,
  createMercadoPagoPixOrder,
  getMercadoPagoApiReadiness,
  getMercadoPagoReadiness,
  isMercadoPagoApiConfigured,
  isMercadoPagoOrderPaid,
  verifyMercadoPagoWebhook,
} from "@/lib/payments";

describe("Mercado Pago Pix Order creation", () => {
  const originalAccessToken = process.env.MP_ACCESS_TOKEN;
  const originalWebhookSecret = process.env.MP_WEBHOOK_SECRET;

  afterEach(() => {
    jest.restoreAllMocks();
    if (originalAccessToken === undefined) delete process.env.MP_ACCESS_TOKEN;
    else process.env.MP_ACCESS_TOKEN = originalAccessToken;
    if (originalWebhookSecret === undefined) delete process.env.MP_WEBHOOK_SECRET;
    else process.env.MP_WEBHOOK_SECRET = originalWebhookSecret;
  });

  it("creates an idempotent server-priced Pix order and extracts the QR details", async () => {
    process.env.MP_ACCESS_TOKEN = "test-access-token";
    process.env.MP_WEBHOOK_SECRET = "test-webhook-secret";
    const fetchMock = jest.spyOn(global, "fetch").mockResolvedValue(new Response(JSON.stringify({
      id: "mp-order-123",
      transactions: {
        payments: [{
          payment_method: {
            qr_code: "pix-copy-paste",
            qr_code_base64: "cXItY29kZQ==",
          },
        }],
      },
    }), { status: 201 }));

    const result = await createMercadoPagoPixOrder({
      paymentId: "local-payment-123",
      amountCents: 1250,
      description: "Game giveaway - números 1, 2",
      payerEmail: "player@example.com",
    });

    expect(result).toEqual({
      providerId: "mp-order-123",
      pixPayload: "pix-copy-paste",
      qrCodeDataUrl: "data:image/png;base64,cXItY29kZQ==",
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.mercadopago.com/v1/orders",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          Authorization: "Bearer test-access-token",
          "X-Idempotency-Key": expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/),
        }),
        body: expect.stringContaining('"total_amount":"12.50"'),
      }),
    );
    const requestBody = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(requestBody.transactions.payments[0].payment_method).toEqual({ id: "pix", type: "bank_transfer" });
    expect(requestBody.payer.email).toBe("player@example.com");
  });

  it("logs safe request metadata for provider 401 responses without logging credentials or PII", async () => {
    process.env.MP_ACCESS_TOKEN = "private-access-token";
    process.env.MP_WEBHOOK_SECRET = "private-webhook-secret";
    const log = jest.spyOn(console, "error").mockImplementation(() => {});
    jest.spyOn(global, "fetch").mockResolvedValue(new Response(JSON.stringify({
      error: "invalid_credentials",
      message: "Unauthorized private-access-token buyer@example.com",
    }), {
      status: 401,
      headers: { "x-request-id": "safe-request-id" },
    }));

    await expect(createMercadoPagoPixOrder({
      paymentId: "local-payment-401",
      amountCents: 500,
      description: "Test raffle",
      payerEmail: "buyer@example.com",
    })).rejects.toThrow("MERCADO_PAGO_PROVIDER_ERROR_401");

    const diagnostics = JSON.stringify(log.mock.calls);
    expect(diagnostics).toContain("create_order");
    expect(diagnostics).toContain("401");
    expect(diagnostics).toContain("invalid_credentials");
    expect(diagnostics).toContain("safe-request-id");
    expect(diagnostics).not.toContain("private-access-token");
    expect(diagnostics).not.toContain("private-webhook-secret");
    expect(diagnostics).not.toContain("buyer@example.com");
  });

  it("cancels a provider Order with an idempotency key and server-only authorization", async () => {
    process.env.MP_ACCESS_TOKEN = "private-access-token";
    process.env.MP_WEBHOOK_SECRET = "private-webhook-secret";
    const fetchMock = jest.spyOn(global, "fetch").mockResolvedValue(new Response(JSON.stringify({
      id: "mp-order-to-cancel",
      external_reference: "local-payment-to-cancel",
      status: "cancelled",
    }), { status: 200 }));

    const result = await cancelMercadoPagoOrder("mp-order-to-cancel");

    expect(result.status).toBe("cancelled");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.mercadopago.com/v1/orders/mp-order-to-cancel/cancel",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          Authorization: "Bearer private-access-token",
          "X-Idempotency-Key": expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/),
        }),
      }),
    );
  });
});

describe("Mercado Pago configuration readiness", () => {
  const originalAccessToken = process.env.MP_ACCESS_TOKEN;
  const originalWebhookSecret = process.env.MP_WEBHOOK_SECRET;

  afterEach(() => {
    if (originalAccessToken === undefined) delete process.env.MP_ACCESS_TOKEN;
    else process.env.MP_ACCESS_TOKEN = originalAccessToken;
    if (originalWebhookSecret === undefined) delete process.env.MP_WEBHOOK_SECRET;
    else process.env.MP_WEBHOOK_SECRET = originalWebhookSecret;
  });

  it("reports only the names of missing or blank variables", () => {
    process.env.MP_ACCESS_TOKEN = "private-access-token";
    process.env.MP_WEBHOOK_SECRET = "  ";

    expect(getMercadoPagoReadiness()).toEqual({
      ready: false,
      missingEnvironmentVariables: ["MP_WEBHOOK_SECRET"],
    });
  });

  it("requires both the access token and webhook secret before enabling payment", () => {
    process.env.MP_ACCESS_TOKEN = "private-access-token";
    process.env.MP_WEBHOOK_SECRET = "private-webhook-secret";

    expect(getMercadoPagoReadiness()).toEqual({ ready: true, missingEnvironmentVariables: [] });
  });

  it("reports both required variable names when neither is available", () => {
    delete process.env.MP_ACCESS_TOKEN;
    delete process.env.MP_WEBHOOK_SECRET;

    expect(getMercadoPagoReadiness()).toEqual({
      ready: false,
      missingEnvironmentVariables: ["MP_ACCESS_TOKEN", "MP_WEBHOOK_SECRET"],
    });
  });

  it("allows safe provider cancellation with an access token while keeping payment creation disabled without webhook secret", () => {
    process.env.MP_ACCESS_TOKEN = "private-access-token";
    delete process.env.MP_WEBHOOK_SECRET;

    expect(getMercadoPagoApiReadiness()).toEqual({ ready: true, missingEnvironmentVariables: [] });
    expect(isMercadoPagoApiConfigured()).toBe(true);
    expect(getMercadoPagoReadiness()).toEqual({
      ready: false,
      missingEnvironmentVariables: ["MP_WEBHOOK_SECRET"],
    });
  });
});

describe("Mercado Pago webhook signature", () => {
  it("verifies the documented HMAC manifest and rejects altered or stale signatures", () => {
    const secret = "test-webhook-secret";
    const now = 1_700_000_000_000;
    const timestamp = String(Math.floor(now / 1000));
    const manifest = `id:order-123;request-id:req-123;ts:${timestamp};`;
    const signature = createHmac("sha256", secret).update(manifest).digest("hex");
    const input = {
      signature: `ts=${timestamp},v1=${signature}`,
      requestId: "req-123",
      dataId: "ORDER-123",
      secret,
      now,
    };

    expect(verifyMercadoPagoWebhook(input)).toBe(true);
    expect(verifyMercadoPagoWebhook({ ...input, requestId: "other-request" })).toBe(false);
    expect(verifyMercadoPagoWebhook({ ...input, now: now + 6 * 60 * 1000 })).toBe(false);
    expect(verifyMercadoPagoWebhook({ ...input, signature: `ts=${timestamp},v1=invalid` })).toBe(false);
  });
});

describe("Mercado Pago Order state", () => {
  it("accepts only an accredited processed Pix transaction with the expected total", () => {
    const order = {
      id: "order-123",
      status: "processed",
      status_detail: "accredited",
      transactions: {
        payments: [{
          amount: "12.50",
          status: "processed",
          status_detail: "accredited",
        }],
      },
    };
    expect(isMercadoPagoOrderPaid(order, 1250)).toBe(true);
    expect(isMercadoPagoOrderPaid(order, 1249)).toBe(false);
    expect(isMercadoPagoOrderPaid({
      ...order,
      transactions: { payments: [{ ...order.transactions.payments[0], status: "pending" }] },
    }, 1250)).toBe(false);
  });
});
