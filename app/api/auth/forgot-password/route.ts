import { createHmac } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  generatePasswordResetCode,
  hashPasswordResetValue,
  isPasswordResetEmailConfigured,
  isPasswordResetRateLimited,
  PASSWORD_RESET_EMAIL_LIMIT,
  PASSWORD_RESET_EMAIL_WINDOW_MS,
  PASSWORD_RESET_IP_LIMIT,
  PASSWORD_RESET_IP_WINDOW_MS,
  PASSWORD_RESET_TTL_MS,
  sendPasswordResetEmail,
} from "@/lib/password-reset";
import { requestPasswordResetSchema } from "@/lib/validation";

function hashRequestIp(ip: string) {
  const secret = process.env.PASSWORD_RESET_SECRET || process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error("Password reset secret is not configured.");
  return createHmac("sha256", secret).update(ip).digest("hex");
}

function genericAcceptedResponse() {
  return NextResponse.json(
    { message: "Se o e-mail estiver cadastrado, você receberá as instruções para redefinir sua senha." },
    { status: 202 },
  );
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Informe um e-mail válido." }, { status: 400 });
  }
  const parsed = requestPasswordResetSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Informe um e-mail válido." }, { status: 400 });

  if (!isPasswordResetEmailConfigured()) {
    return NextResponse.json({ error: "Recuperação por e-mail ainda não está configurada neste ambiente." }, { status: 503 });
  }

  try {
    const email = parsed.data.email;
    const forwardedIp = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    const requestIp = request.headers.get("x-real-ip")?.trim() || forwardedIp || "unknown";
    const requestIpHash = hashRequestIp(requestIp);
    const now = new Date();
    const [emailRequests, ipRequests] = await Promise.all([
      db.passwordResetChallenge.count({
        where: { email, createdAt: { gte: new Date(now.getTime() - PASSWORD_RESET_EMAIL_WINDOW_MS) } },
      }),
      db.passwordResetChallenge.count({
        where: { requestIpHash, createdAt: { gte: new Date(now.getTime() - PASSWORD_RESET_IP_WINDOW_MS) } },
      }),
    ]);
    if (
      isPasswordResetRateLimited(emailRequests, PASSWORD_RESET_EMAIL_LIMIT) ||
      isPasswordResetRateLimited(ipRequests, PASSWORD_RESET_IP_LIMIT)
    ) {
      return NextResponse.json({ error: "Muitas solicitações. Aguarde antes de tentar novamente." }, { status: 429 });
    }

    const user = await db.user.findUnique({ where: { email }, select: { id: true, name: true, email: true } });
    const code = generatePasswordResetCode();
    const challenge = await db.$transaction(async (transaction) => {
      await transaction.passwordResetChallenge.deleteMany({
        where: { expiresAt: { lt: new Date(now.getTime() - 24 * 60 * 60 * 1000) } },
      });
      await transaction.passwordResetChallenge.updateMany({
        where: { email, consumedAt: null },
        data: { consumedAt: now },
      });
      return transaction.passwordResetChallenge.create({
        data: {
          email,
          codeHash: hashPasswordResetValue(code),
          requestIpHash,
          expiresAt: new Date(now.getTime() + PASSWORD_RESET_TTL_MS),
        },
        select: { id: true },
      });
    });

    if (user) {
      try {
        await sendPasswordResetEmail({ email: user.email, name: user.name, code });
      } catch {
        await db.passwordResetChallenge.updateMany({
          where: { id: challenge.id, consumedAt: null },
          data: { consumedAt: new Date() },
        });
        console.error("Password reset email delivery failed.", { provider: process.env.EMAIL_PROVIDER });
      }
    }

    return genericAcceptedResponse();
  } catch (error) {
    console.error("Password reset request failed.", error);
    return NextResponse.json({ error: "Não foi possível solicitar a recuperação agora." }, { status: 503 });
  }
}
