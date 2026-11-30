import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { isEmailConfigured, sendBrandedEmail } from "@/lib/email";

export const PASSWORD_RESET_TTL_MS = 10 * 60 * 1000;
export const PASSWORD_RESET_EMAIL_WINDOW_MS = 60 * 60 * 1000;
export const PASSWORD_RESET_IP_WINDOW_MS = 15 * 60 * 1000;
export const PASSWORD_RESET_EMAIL_LIMIT = 3;
export const PASSWORD_RESET_IP_LIMIT = 10;
export const PASSWORD_RESET_ATTEMPT_LIMIT = 5;

function getResetSecret() {
  const secret = process.env.PASSWORD_RESET_SECRET || process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error("PASSWORD_RESET_SECRET (ou AUTH_SECRET) deve ter ao menos 32 caracteres.");
  return secret;
}

export function generatePasswordResetCode() {
  return randomInt(0, 1_000_000).toString().padStart(6, "0");
}

export function hashPasswordResetValue(value: string) {
  return createHmac("sha256", getResetSecret()).update(value).digest("hex");
}

export function verifyPasswordResetCode(code: string, storedHash: string) {
  const expected = Buffer.from(storedHash, "hex");
  const actual = Buffer.from(hashPasswordResetValue(code), "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function hasPasswordResetExpired(expiresAt: Date, now = new Date()) {
  return expiresAt.getTime() <= now.getTime();
}

export function isPasswordResetRateLimited(count: number, limit: number) {
  return count >= limit;
}

export function isPasswordResetEmailConfigured() {
  const appUrl = process.env.APP_URL;
  if (!isEmailConfigured() || !appUrl) return false;
  try {
    const protocol = new URL(appUrl).protocol;
    if (protocol !== "http:" && protocol !== "https:") return false;
  } catch {
    return false;
  }
  return true;
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]!);
}

export async function sendPasswordResetEmail(input: { email: string; name: string; code: string }) {
  const appUrl = process.env.APP_URL;
  if (!isPasswordResetEmailConfigured() || !appUrl) throw new Error("Configure EMAIL_PROVIDER, EMAIL_FROM, APP_URL e as credenciais do provedor selecionado.");

  const parsedUrl = new URL(appUrl);
  if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
    throw new Error("APP_URL deve usar HTTP ou HTTPS.");
  }
  const origin = parsedUrl.origin;
  const name = escapeHtml(input.name);
  const code = escapeHtml(input.code);
  const html = `<!doctype html><html lang="pt-BR"><body style="margin:0;padding:32px 12px;background:#f7f7fb;font-family:Arial,sans-serif;color:#211b32"><table role="presentation" style="width:100%;max-width:560px;margin:0 auto;border:1px solid #e7e4ef;border-radius:16px;background:#fff"><tr><td style="padding:30px"><div style="font-size:13px;font-weight:800;letter-spacing:1px;color:#7952dc">✦ GAMER LUCKY</div><h1 style="margin:22px 0 8px;font-size:24px">Redefina sua senha</h1><p style="font-size:15px;line-height:1.6">Olá, ${name}. Use o código abaixo para criar uma nova senha para sua conta.</p><div style="margin:24px 0;padding:18px;border-radius:12px;background:#eee8ff;text-align:center;color:#6841c6;font-size:34px;font-weight:800;letter-spacing:9px">${code}</div><p style="font-size:13px;line-height:1.6;color:#777387">O código expira em 10 minutos e só pode ser usado uma vez. Se você não solicitou a redefinição, ignore este e-mail.</p><a href="${origin}/redefinir-senha" style="display:inline-block;margin-top:8px;padding:12px 18px;border-radius:9px;background:#c7ff4b;color:#202718;text-decoration:none;font-weight:700">Redefinir senha</a><p style="margin-top:28px;font-size:11px;color:#777387">Gamer Lucky · Sua próxima fase começa aqui.</p></td></tr></table></body></html>`;
  const subject = "Seu código para redefinir a senha — Gamer Lucky";
  await sendBrandedEmail({ to: input.email, subject, html });
}
