import {
  createLivePixPayment,
  findReceivedLivePixPayment,
  getLivePixPayment,
  getLivePixReadiness,
  isLivePixCheckoutUrl,
  livePixPaymentMatches,
  parseLivePixPaymentEvent,
} from "@/lib/payments";

let testCredentialId = 0;

describe("LivePix checkout API", () => {
  let serial = 0;
  const originalEnvironment = {
    clientId: process.env.LIVEPIX_CLIENT_ID,
    clientSecret: process.env.LIVEPIX_CLIENT_SECRET,
    appUrl: process.env.APP_URL,
  };

  beforeEach(() => {
    jest.restoreAllMocks();
    serial = ++testCredentialId;
    process.env.LIVEPIX_CLIENT_ID = `client-${serial}`;
    process.env.LIVEPIX_CLIENT_SECRET = `secret-${serial}`;
    process.env.APP_URL = "https://gamerlucky.example";
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (originalEnvironment.clientId === undefined) delete process.env.LIVEPIX_CLIENT_ID;
    else process.env.LIVEPIX_CLIENT_ID = originalEnvironment.clientId;
    if (originalEnvironment.clientSecret === undefined) delete process.env.LIVEPIX_CLIENT_SECRET;
    else process.env.LIVEPIX_CLIENT_SECRET = originalEnvironment.clientSecret;
    if (originalEnvironment.appUrl === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = originalEnvironment.appUrl;
  });

  function tokenResponse() {
    return new Response(JSON.stringify({ access_token: "private-token", expires_in: 3600 }), { status: 200 });
  }

  it("requests a server-priced hosted checkout using OAuth client credentials", async () => {
    const fetchMock = jest.spyOn(global, "fetch")
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(new Response(JSON.stringify({
        data: {
          reference: "livepix-reference-1",
          redirectUrl: "https://checkout.livepix.gg/checkout-1",
        },
      }), { status: 201 }));

    const result = await createLivePixPayment({ paymentId: "local-payment-1", amountCents: 1250 });

    expect(result.providerId).toBe("livepix-reference-1");
    expect(result.pixPayload).toBe("https://checkout.livepix.gg/checkout-1");
    expect(result.qrCodeDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(fetchMock).toHaveBeenNthCalledWith(1, "https://oauth.livepix.gg/oauth2/token", expect.objectContaining({
      method: "POST",
      body: expect.any(URLSearchParams),
    }));
    const tokenBody = fetchMock.mock.calls[0][1]?.body as URLSearchParams;
    expect(tokenBody.get("grant_type")).toBe("client_credentials");
    expect(tokenBody.get("client_id")).toBe(`client-${serial}`);
    expect(tokenBody.get("scope")).toContain("payments:write");
    expect(fetchMock).toHaveBeenNthCalledWith(2, "https://api.livepix.gg/v2/payments", expect.objectContaining({
      method: "POST",
      headers: expect.objectContaining({ Authorization: "Bearer private-token" }),
    }));
    const checkoutRequest = JSON.parse(String(fetchMock.mock.calls[1][1]?.body));
    expect(checkoutRequest).toEqual({
      amount: 1250,
      currency: "BRL",
      redirectUrl: "https://gamerlucky.example/payment/local-payment-1",
    });
  });

  it("does not mint an OAuth token for every API request in the same process", async () => {
    const fetchMock = jest.spyOn(global, "fetch")
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { reference: "ref-1", redirectUrl: "https://checkout.livepix.gg/1" } }), { status: 201 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { reference: "ref-2", redirectUrl: "https://checkout.livepix.gg/2" } }), { status: 201 }));

    await createLivePixPayment({ paymentId: "local-1", amountCents: 100 });
    await createLivePixPayment({ paymentId: "local-2", amountCents: 200 });

    expect(fetchMock.mock.calls.filter(([url]) => url === "https://oauth.livepix.gg/oauth2/token")).toHaveLength(1);
  });

  it("rejects checkout URLs outside the official LivePix checkout host", async () => {
    jest.spyOn(global, "fetch")
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(new Response(JSON.stringify({
        data: { reference: "ref-unsafe", redirectUrl: "https://attacker.example/checkout" },
      }), { status: 201 }));

    await expect(createLivePixPayment({ paymentId: "local-payment", amountCents: 100 }))
      .rejects.toThrow("LIVEPIX_INVALID_CHECKOUT_RESPONSE");
  });

  it("does not include secret provider response text in diagnostics", async () => {
    const log = jest.spyOn(console, "error").mockImplementation(() => {});
    jest.spyOn(global, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({
        message: "private-token private-secret buyer@example.com",
      }), { status: 401 }));

    await expect(createLivePixPayment({ paymentId: "local-payment", amountCents: 100 }))
      .rejects.toThrow("LIVEPIX_PROVIDER_ERROR_401");
    const diagnostics = JSON.stringify(log.mock.calls);
    expect(diagnostics).toContain("oauth");
    expect(diagnostics).toContain("401");
    expect(diagnostics).not.toContain("private-token");
    expect(diagnostics).not.toContain("private-secret");
    expect(diagnostics).not.toContain("buyer@example.com");
  });
});

describe("LivePix payment verification", () => {
  const originalEnvironment = {
    clientId: process.env.LIVEPIX_CLIENT_ID,
    clientSecret: process.env.LIVEPIX_CLIENT_SECRET,
    appUrl: process.env.APP_URL,
  };

  beforeEach(() => {
    testCredentialId += 1;
    process.env.LIVEPIX_CLIENT_ID = `verification-client-${testCredentialId}`;
    process.env.LIVEPIX_CLIENT_SECRET = `verification-secret-${testCredentialId}`;
    process.env.APP_URL = "https://gamerlucky.example";
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (originalEnvironment.clientId === undefined) delete process.env.LIVEPIX_CLIENT_ID;
    else process.env.LIVEPIX_CLIENT_ID = originalEnvironment.clientId;
    if (originalEnvironment.clientSecret === undefined) delete process.env.LIVEPIX_CLIENT_SECRET;
    else process.env.LIVEPIX_CLIENT_SECRET = originalEnvironment.clientSecret;
    if (originalEnvironment.appUrl === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = originalEnvironment.appUrl;
  });

  it("reads a received payment by reference and confirms it through the payment details endpoint", async () => {
    jest.spyOn(global, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: "verification-token", expires_in: 3600 }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        data: [{ id: "provider-payment-1", reference: "local-payment-1", amount: 1250, currency: "BRL" }],
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        data: { id: "provider-payment-1", reference: "local-payment-1", amount: 1250, currency: "BRL" },
      }), { status: 200 }));

    await expect(findReceivedLivePixPayment("local-payment-1")).resolves.toEqual({
      id: "provider-payment-1",
      reference: "local-payment-1",
      amount: 1250,
      currency: "BRL",
    });
  });

  it("validates a payment event only as an untrusted trigger and checks exact account/payment fields", async () => {
    const event = {
      userId: "livepix-user",
      clientId: "livepix-app",
      event: "new",
      resource: { id: "provider-id", reference: "local-payment", type: "payment" },
    };
    expect(parseLivePixPaymentEvent(event)).toEqual({
      userId: "livepix-user",
      clientId: "livepix-app",
      paymentId: "provider-id",
      reference: "local-payment",
    });
    expect(parseLivePixPaymentEvent({ ...event, event: "unknown" })).toBeNull();
    expect(parseLivePixPaymentEvent({ ...event, resource: { ...event.resource, type: "message" } })).toBeNull();
    expect(livePixPaymentMatches({
      id: "provider-id", reference: "local-payment", amount: 1250, currency: "BRL",
    }, "local-payment", 1250)).toBe(true);
    expect(livePixPaymentMatches({
      id: "provider-id", reference: "local-payment", amount: 1249, currency: "BRL",
    }, "local-payment", 1250)).toBe(false);
  });

  it("reports missing configuration names and only accepts the LivePix hosted checkout origin", () => {
    expect(isLivePixCheckoutUrl("https://checkout.livepix.gg/ref")).toBe(true);
    expect(isLivePixCheckoutUrl("javascript:alert(1)")).toBe(false);
    expect(isLivePixCheckoutUrl("https://example.com/ref")).toBe(false);

    delete process.env.LIVEPIX_CLIENT_SECRET;
    expect(getLivePixReadiness()).toEqual({
      ready: false,
      missingEnvironmentVariables: ["LIVEPIX_CLIENT_SECRET"],
    });
  });

  it("gets payment details using the server-only bearer token", async () => {
    const fetchMock = jest.spyOn(global, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: "api-token", expires_in: 3600 }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        data: { id: "provider-id", reference: "local-id", amount: 700, currency: "BRL" },
      }), { status: 200 }));
    await expect(getLivePixPayment("provider-id")).resolves.toEqual({
      id: "provider-id", reference: "local-id", amount: 700, currency: "BRL",
    });
    expect(fetchMock.mock.calls[1][0]).toBe("https://api.livepix.gg/v2/payments/provider-id");
    expect(fetchMock.mock.calls[1][1]?.headers).toEqual(expect.objectContaining({ Authorization: "Bearer api-token" }));
  });
});
