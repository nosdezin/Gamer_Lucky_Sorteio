import { createHmac } from "node:crypto";
import {
  createSyncPayPixCharge,
  getSyncPayReadiness,
  isSyncPayConfigured,
  requestSyncPayRefund,
  SyncPayError,
  verifySyncPayWebhook,
} from "@/lib/payments";

describe("SyncPay payment service", () => {
  const originalEnvironment = process.env;
  let fetchMock: jest.SpiedFunction<typeof fetch>;

  beforeEach(() => {
    process.env = { ...originalEnvironment };
    process.env.SYNCPAY_CLIENT_ID = `test-client-${Date.now()}-${Math.random()}`;
    process.env.SYNCPAY_CLIENT_SECRET = "test-secret";
    process.env.SYNCPAY_TRANSACTION_WEBHOOK_SECRET = "transaction-secret";
    process.env.SYNCPAY_REFUND_WEBHOOK_SECRET = "refund-secret";
    fetchMock = jest.spyOn(global, "fetch");
  });

  afterEach(() => {
    jest.restoreAllMocks();
    process.env = originalEnvironment;
  });

  it("authenticates once, creates a Pix charge with server-calculated reais, and caches the token", async () => {
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: "access-token", expires_in: 3600 }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ identifier: "syncpay-id", pix_code: "pix-code" }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ identifier: "syncpay-id-2", pix_code: "pix-code-2" }), { status: 200 }));

    await expect(createSyncPayPixCharge({
      amountCents: 725,
      description: "Gamer Lucky - pagamento local-id",
      customerName: "Player",
      customerEmail: "player@example.com",
    })).resolves.toEqual({ providerId: "syncpay-id", pixCode: "pix-code" });
    await createSyncPayPixCharge({
      amountCents: 300,
      description: "Gamer Lucky - pagamento next-id",
      customerName: "Player",
      customerEmail: "player@example.com",
    });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock).toHaveBeenNthCalledWith(1, "https://api.syncpayments.com.br/api/partner/v1/auth-token", expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ client_id: process.env.SYNCPAY_CLIENT_ID, client_secret: "test-secret" }),
    }));
    expect(fetchMock).toHaveBeenNthCalledWith(2, "https://api.syncpayments.com.br/api/partner/v1/cash-in", expect.objectContaining({
      method: "POST",
      headers: expect.objectContaining({ Authorization: "Bearer access-token" }),
      body: JSON.stringify({
        amount: 7.25,
        description: "Gamer Lucky - pagamento local-id",
        client: { name: "Player", email: "player@example.com" },
      }),
    }));
  });

  it("requires both API credentials and independent transaction/refund webhook secrets", () => {
    delete process.env.SYNCPAY_REFUND_WEBHOOK_SECRET;

    expect(isSyncPayConfigured()).toBe(false);
    expect(getSyncPayReadiness()).toEqual({
      ready: false,
      missingEnvironmentVariables: ["SYNCPAY_REFUND_WEBHOOK_SECRET"],
    });
  });

  it("rejects amounts below the provider minimum", async () => {
    await expect(createSyncPayPixCharge({
      amountCents: 99,
      description: "invalid",
      customerName: "Player",
      customerEmail: "player@example.com",
    })).rejects.toThrow("Valor inválido");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("surfaces provider status without exposing response bodies", async () => {
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: "access-token", expires_in: 3600 }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: "wait_for_approval" }), { status: 422 }));

    await expect(createSyncPayPixCharge({
      amountCents: 500,
      description: "Gamer Lucky",
      customerName: "Player",
      customerEmail: "player@example.com",
    })).rejects.toMatchObject({
      name: "SyncPayError",
      statusCode: 422,
      code: "wait_for_approval",
    } satisfies Partial<SyncPayError>);
  });

  it("requests a Pix refund with the provider-required reason", async () => {
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: "access-token", expires_in: 3600 }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        data: { code: "rfd_123abc", status: "requested" },
      }), { status: 201 }));

    await expect(requestSyncPayRefund("syncpay-transaction-id")).resolves.toEqual({
      code: "rfd_123abc",
      status: "requested",
    });
    expect(fetchMock).toHaveBeenLastCalledWith(
      "https://api.syncpayments.com.br/api/partner/v1/transaction/syncpay-transaction-id/refund",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          reason: "buyer_withdrawal",
          reason_details: "Participante solicitou o reembolso pelo Gamer Lucky.",
        }),
      }),
    );
  });

  it("validates SyncPay signatures, event families, and the five-minute replay window", () => {
    const rawBody = JSON.stringify({ event: "transaction.updated", event_id: "evt_1" });
    const timestamp = String(Math.floor(Date.now() / 1000));
    const digest = createHmac("sha256", "transaction-secret")
      .update(`${timestamp}.${rawBody}`)
      .digest("hex");

    expect(verifySyncPayWebhook(rawBody, `t=${timestamp},v1=${digest}`, "transaction.updated"))
      .toEqual({ event: "transaction.updated", event_id: "evt_1" });
    expect(() => verifySyncPayWebhook(rawBody, `t=${timestamp},v1=${digest}`, "refund.updated"))
      .toThrow("SYNCPAY_WEBHOOK_SIGNATURE_INVALID");
    expect(() => verifySyncPayWebhook(rawBody, `t=1,v1=${digest}`, "transaction.updated"))
      .toThrow("SYNCPAY_WEBHOOK_SIGNATURE_INVALID");
  });
});
