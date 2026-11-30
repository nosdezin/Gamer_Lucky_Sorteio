import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import {
  hasPasswordResetExpired,
  PASSWORD_RESET_ATTEMPT_LIMIT,
  verifyPasswordResetCode,
} from "@/lib/password-reset";
import { resetPasswordSchema } from "@/lib/validation";

const invalidCodeResponse = () => NextResponse.json(
  { error: "Código inválido ou expirado. Solicite um novo código e tente novamente." },
  { status: 400 },
);

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Confira o e-mail, código e nova senha." }, { status: 400 });
  }
  const parsed = resetPasswordSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Confira o e-mail, código de 6 dígitos e nova senha (12 a 128 caracteres)." }, { status: 400 });

  try {
    const { email, code, password } = parsed.data;
    const challenge = await db.passwordResetChallenge.findFirst({
      where: { email },
      orderBy: { createdAt: "desc" },
    });
    if (!challenge || challenge.consumedAt || hasPasswordResetExpired(challenge.expiresAt) || challenge.attemptCount >= PASSWORD_RESET_ATTEMPT_LIMIT) {
      return invalidCodeResponse();
    }

    const codeMatches = verifyPasswordResetCode(code, challenge.codeHash);
    if (!codeMatches) {
      await db.passwordResetChallenge.updateMany({
        where: {
          id: challenge.id,
          consumedAt: null,
          attemptCount: challenge.attemptCount,
          expiresAt: { gt: new Date() },
        },
        data: { attemptCount: { increment: 1 } },
      });
      return invalidCodeResponse();
    }

    const passwordHash = await hashPassword(password);
    const now = new Date();
    const updated = await db.$transaction(async (transaction) => {
      const consumed = await transaction.passwordResetChallenge.updateMany({
        where: {
          id: challenge.id,
          consumedAt: null,
          attemptCount: challenge.attemptCount,
          expiresAt: { gt: now },
        },
        data: { consumedAt: now, attemptCount: { increment: 1 } },
      });
      if (consumed.count !== 1) return false;
      const user = await transaction.user.updateMany({
        where: { email },
        data: { passwordHash },
      });
      return user.count === 1;
    });
    if (!updated) return invalidCodeResponse();
    return NextResponse.json({ message: "Senha redefinida. Entre com sua nova senha." });
  } catch (error) {
    console.error("Password reset failed.", error);
    return NextResponse.json({ error: "Não foi possível redefinir a senha agora." }, { status: 500 });
  }
}
