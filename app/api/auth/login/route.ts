import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { createSession } from "@/lib/auth";
import { verifyPassword } from "@/lib/password";
import { loginSchema } from "@/lib/validation";

export async function POST(request: NextRequest) {
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Corpo JSON inválido." }, { status: 400 }); }
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Informe e-mail e senha válidos." }, { status: 400 });
  const user = await db.user.findUnique({ where: { email: parsed.data.email } });
  const matches = user ? await verifyPassword(parsed.data.password, user.passwordHash) : false;
  if (!user || !matches) return NextResponse.json({ error: "E-mail ou senha incorretos." }, { status: 401 });
  await createSession(user);
  return NextResponse.json({ user: { role: user.role, profileCompleted: user.profileCompleted } });
}
