import { NextRequest } from "next/server";
import { POST as requestReset } from "@/app/api/auth/forgot-password/route";
import { POST as resetPassword } from "@/app/api/auth/reset-password/route";
import { db } from "@/lib/db";
import { hashPasswordResetValue } from "@/lib/password-reset";
import nodemailer from "nodemailer";

jest.mock("nodemailer", () => ({ createTransport: jest.fn() }));

jest.mock("@/lib/db", () => ({
  db: {
    passwordResetChallenge: {
      count: jest.fn(),
      create: jest.fn(),
      findFirst: jest.fn(),
      updateMany: jest.fn(),
    },
    user: { findUnique: jest.fn() },
    $transaction: jest.fn(),
  },
}));

const mockedDb = db as unknown as {
  passwordResetChallenge: {
    count: jest.Mock;
    create: jest.Mock;
    findFirst: jest.Mock;
    updateMany: jest.Mock;
  };
  user: { findUnique: jest.Mock };
  $transaction: jest.Mock;
};
const mockedCreateTransport = nodemailer.createTransport as jest.Mock;
const sendMailMock = jest.fn();

function jsonRequest(path: string, body: unknown) {
  return new NextRequest(`http://localhost${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "192.0.2.1" },
    body: JSON.stringify(body),
  });
}

describe("password recovery endpoints", () => {
  const originalEnv = process.env;
  let fetchMock: jest.SpiedFunction<typeof fetch>;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, "error").mockImplementation(() => {});
    process.env = {
      ...originalEnv,
      AUTH_SECRET: "test-secret-with-more-than-thirty-two-characters",
      PASSWORD_RESET_SECRET: "another-test-secret-with-more-than-32-characters",
      EMAIL_PROVIDER: "resend",
      RESEND_API_KEY: "test-resend-key",
      EMAIL_FROM: "Gamer Lucky <test@example.com>",
      APP_URL: "https://gamerlucky.example",
    };
    mockedDb.passwordResetChallenge.count.mockResolvedValue(0);
    fetchMock = jest.spyOn(global, "fetch").mockResolvedValue(new Response("{}", { status: 200 }));
    sendMailMock.mockReset().mockResolvedValue({ messageId: "test-message" });
    mockedCreateTransport.mockReset().mockReturnValue({ sendMail: sendMailMock });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    process.env = originalEnv;
  });

  it("returns the same response for unknown addresses and does not send an email", async () => {
    mockedDb.user.findUnique.mockResolvedValue(null);
    mockedDb.$transaction.mockImplementation(async (callback) => callback({
      passwordResetChallenge: {
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
        updateMany: jest.fn(),
        create: jest.fn().mockResolvedValue({ id: "challenge" }),
      },
    }));

    const response = await requestReset(jsonRequest("/api/auth/forgot-password", { email: "missing@example.com" }));

    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({
      message: "Se o e-mail estiver cadastrado, você receberá as instruções para redefinir sua senha.",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends a branded code without returning it and fails explicitly when mail is unconfigured", async () => {
    mockedDb.user.findUnique.mockResolvedValue({ id: "user", name: "Player", email: "player@example.com" });
    mockedDb.$transaction.mockImplementation(async (callback) => callback({
      passwordResetChallenge: {
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
        updateMany: jest.fn(),
        create: jest.fn().mockImplementation(async ({ data }) => {
          expect(data.codeHash).toMatch(/^[a-f0-9]{64}$/);
          return { id: "challenge" };
        }),
      },
    }));

    const response = await requestReset(jsonRequest("/api/auth/forgot-password", { email: "player@example.com" }));
    const body = await response.json();
    const emailPayload = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));

    expect(response.status).toBe(202);
    expect(body.message).toBe("Se o e-mail estiver cadastrado, você receberá as instruções para redefinir sua senha.");
    expect(body.message).not.toMatch(/\d{6}/);
    expect(emailPayload.subject).toContain("Gamer Lucky");
    expect(emailPayload.html).toContain("GAMER LUCKY");
    expect(emailPayload.html).toMatch(/\d{6}/);

    delete process.env.RESEND_API_KEY;
    const unavailable = await requestReset(jsonRequest("/api/auth/forgot-password", { email: "player@example.com" }));
    expect(unavailable.status).toBe(503);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("uses the explicitly selected Mailtrap SMTP sandbox with TLS and branded content", async () => {
    process.env.EMAIL_PROVIDER = "mailtrap";
    process.env.MAILTRAP_SMTP_HOST = "sandbox.smtp.mailtrap.io";
    process.env.MAILTRAP_SMTP_PORT = "2525";
    process.env.MAILTRAP_SMTP_USER = "sandbox-user";
    process.env.MAILTRAP_SMTP_PASS = "sandbox-password";
    mockedDb.user.findUnique.mockResolvedValue({ id: "user", name: "Player", email: "player@example.com" });
    mockedDb.$transaction.mockImplementation(async (callback) => callback({
      passwordResetChallenge: {
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
        updateMany: jest.fn(),
        create: jest.fn().mockResolvedValue({ id: "challenge" }),
      },
    }));

    const response = await requestReset(jsonRequest("/api/auth/forgot-password", { email: "player@example.com" }));
    const mail = sendMailMock.mock.calls[0][0];
    const smtpConfig = mockedCreateTransport.mock.calls[0][0];

    expect(response.status).toBe(202);
    expect(smtpConfig).toMatchObject({
      host: "sandbox.smtp.mailtrap.io",
      port: 2525,
      secure: false,
      requireTLS: true,
      auth: { user: "sandbox-user", pass: "sandbox-password" },
    });
    expect(mail.subject).toContain("Gamer Lucky");
    expect(mail.html).toContain("GAMER LUCKY");
    expect(mail.html).toMatch(/\d{6}/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not claim email recovery is configured when Mailtrap credentials are incomplete", async () => {
    process.env.EMAIL_PROVIDER = "mailtrap";
    process.env.MAILTRAP_SMTP_HOST = "sandbox.smtp.mailtrap.io";
    delete process.env.MAILTRAP_SMTP_PORT;
    delete process.env.MAILTRAP_SMTP_USER;
    delete process.env.MAILTRAP_SMTP_PASS;

    const response = await requestReset(jsonRequest("/api/auth/forgot-password", { email: "player@example.com" }));

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: expect.stringContaining("não está configurada") });
    expect(mockedDb.user.findUnique).not.toHaveBeenCalled();
    expect(sendMailMock).not.toHaveBeenCalled();
  });

  it("rate-limits reset email requests by address before checking whether an account exists", async () => {
    mockedDb.passwordResetChallenge.count.mockResolvedValueOnce(3).mockResolvedValueOnce(0);

    const response = await requestReset(jsonRequest("/api/auth/forgot-password", { email: "limited@example.com" }));

    expect(response.status).toBe(429);
    expect(mockedDb.user.findUnique).not.toHaveBeenCalled();
    expect(mockedDb.$transaction).not.toHaveBeenCalled();
  });

  it("updates the password only when one valid, unexpired challenge is atomically consumed", async () => {
    mockedDb.passwordResetChallenge.findFirst.mockResolvedValue({
      id: "challenge",
      email: "player@example.com",
      codeHash: hashPasswordResetValue("012345"),
      attemptCount: 0,
      consumedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    });
    const challengeUpdateMany = jest.fn().mockResolvedValue({ count: 1 });
    const userUpdateMany = jest.fn().mockResolvedValue({ count: 1 });
    mockedDb.$transaction.mockImplementation(async (callback) => callback({
      passwordResetChallenge: { updateMany: challengeUpdateMany },
      user: { updateMany: userUpdateMany },
    }));

    const response = await resetPassword(jsonRequest("/api/auth/reset-password", {
      email: "player@example.com",
      code: "012345",
      password: "A-new-strong-password-2026",
    }));

    expect(response.status).toBe(200);
    expect(challengeUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: "challenge", consumedAt: null, attemptCount: 0 }),
      data: expect.objectContaining({ consumedAt: expect.any(Date) }),
    }));
    expect(userUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { email: "player@example.com" },
      data: { passwordHash: expect.stringMatching(/^scrypt\$/) },
    }));
    mockedDb.passwordResetChallenge.findFirst.mockResolvedValue({
      id: "challenge",
      email: "player@example.com",
      codeHash: hashPasswordResetValue("012345"),
      attemptCount: 1,
      consumedAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
    });
    expect((await resetPassword(jsonRequest("/api/auth/reset-password", {
      email: "player@example.com", code: "012345", password: "A-new-strong-password-2026",
    }))).status).toBe(400);
  });

  it("rejects expired and already-used codes, and increments wrong-code attempts", async () => {
    mockedDb.passwordResetChallenge.findFirst.mockResolvedValue({
      id: "challenge",
      email: "player@example.com",
      codeHash: hashPasswordResetValue("012345"),
      attemptCount: 0,
      consumedAt: null,
      expiresAt: new Date(Date.now() - 1),
    });
    expect((await resetPassword(jsonRequest("/api/auth/reset-password", {
      email: "player@example.com", code: "012345", password: "A-new-strong-password-2026",
    }))).status).toBe(400);

    mockedDb.passwordResetChallenge.findFirst.mockResolvedValue({
      id: "challenge",
      email: "player@example.com",
      codeHash: hashPasswordResetValue("012345"),
      attemptCount: 0,
      consumedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    });
    mockedDb.passwordResetChallenge.updateMany.mockResolvedValue({ count: 1 });
    expect((await resetPassword(jsonRequest("/api/auth/reset-password", {
      email: "player@example.com", code: "999999", password: "A-new-strong-password-2026",
    }))).status).toBe(400);
    expect(mockedDb.passwordResetChallenge.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: { attemptCount: { increment: 1 } },
    }));

    mockedDb.passwordResetChallenge.findFirst.mockResolvedValue({
      id: "challenge",
      email: "player@example.com",
      codeHash: hashPasswordResetValue("012345"),
      attemptCount: 5,
      consumedAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
    });
    expect((await resetPassword(jsonRequest("/api/auth/reset-password", {
      email: "player@example.com", code: "012345", password: "A-new-strong-password-2026",
    }))).status).toBe(400);
    expect(mockedDb.$transaction).not.toHaveBeenCalled();
  });
});
