import nodemailer from "nodemailer";

export type BrandedEmail = {
  to: string;
  subject: string;
  html: string;
};

export function isEmailConfigured() {
  const provider = process.env.EMAIL_PROVIDER;
  const from = process.env.EMAIL_FROM;
  const appUrl = process.env.APP_URL;
  if (!from || !appUrl) return false;
  try {
    const protocol = new URL(appUrl).protocol;
    if (protocol !== "http:" && protocol !== "https:") return false;
  } catch {
    return false;
  }
  if (provider === "resend") return Boolean(process.env.RESEND_API_KEY);
  if (provider === "mailtrap") {
    const port = Number(process.env.MAILTRAP_SMTP_PORT);
    return Boolean(
      process.env.MAILTRAP_SMTP_HOST &&
      process.env.MAILTRAP_SMTP_USER &&
      process.env.MAILTRAP_SMTP_PASS &&
      Number.isInteger(port) && port > 0 && port <= 65535,
    );
  }
  return false;
}

export async function sendBrandedEmail(email: BrandedEmail) {
  const provider = process.env.EMAIL_PROVIDER;
  const from = process.env.EMAIL_FROM;
  if (!isEmailConfigured() || !from) {
    throw new Error("Configure EMAIL_PROVIDER, EMAIL_FROM e as credenciais do provedor selecionado.");
  }

  if (provider === "mailtrap") {
    const host = process.env.MAILTRAP_SMTP_HOST;
    const port = Number(process.env.MAILTRAP_SMTP_PORT);
    const user = process.env.MAILTRAP_SMTP_USER;
    const pass = process.env.MAILTRAP_SMTP_PASS;
    if (!host || !user || !pass || !Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error("Credenciais SMTP do Mailtrap Sandbox incompletas.");
    }
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      requireTLS: port !== 465,
      auth: { user, pass },
      connectionTimeout: 12_000,
      greetingTimeout: 12_000,
      socketTimeout: 12_000,
    });
    await transporter.sendMail({ from, ...email });
    return;
  }

  if (provider !== "resend") {
    throw new Error("EMAIL_PROVIDER inválido.");
  }
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) throw new Error("Credencial do Resend ausente.");
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [email.to], subject: email.subject, html: email.html }),
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error(`O provedor de e-mail retornou ${response.status}.`);
}
