import { db } from "@/lib/db";
import { isEmailConfigured, sendBrandedEmail } from "@/lib/email";
import { getRafflePlatformLabel, getRafflePlatforms } from "@/lib/raffle-platforms";

type NewRaffle = {
  id: string;
  title: string;
  prize: string;
  platform: string;
  platforms?: string;
  priceCents: number;
  createdAt: Date;
};

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]!);
}

export function newRaffleEmail(input: NewRaffle, name: string) {
  const game = escapeHtml(input.prize);
  const title = escapeHtml(input.title);
  const greeting = escapeHtml(name);
  const platform = getRafflePlatforms(input.platforms, input.platform)
    .map(getRafflePlatformLabel)
    .map(escapeHtml)
    .join(" · ");
  const price = input.priceCents === 0
    ? "Grátis"
    : (input.priceCents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const appUrl = process.env.APP_URL;
  const subjectPrize = input.prize.replace(/[\r\n]+/g, " ").slice(0, 160);
  let raffleUrl = "#";
  if (appUrl) {
    try {
      const parsed = new URL(appUrl);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        raffleUrl = `${parsed.origin}/sorteios/${encodeURIComponent(input.id)}`;
      }
    } catch {
      raffleUrl = "#";
    }
  }
  return {
    subject: `Novo sorteio Gamer Lucky: ${subjectPrize}`,
    html: `<!doctype html><html lang="pt-BR"><body style="margin:0;padding:32px 12px;background:#f7f7fb;font-family:Arial,sans-serif;color:#211b32"><table role="presentation" style="width:100%;max-width:560px;margin:0 auto;border:1px solid #e7e4ef;border-radius:16px;background:#fff"><tr><td style="padding:30px"><div style="font-size:13px;font-weight:800;letter-spacing:1px;color:#7952dc">✦ GAMER LUCKY</div><h1 style="margin:22px 0 8px;font-size:24px">Novo sorteio no ar!</h1><p style="font-size:15px;line-height:1.6">Olá, ${greeting}! Chegou uma nova chance para garantir seu próximo jogo.</p><div style="margin:20px 0;padding:18px;border-radius:12px;background:#f4f0ff"><p style="margin:0 0 5px;color:#777387;font-size:11px">${platform}</p><h2 style="margin:0 0 6px;font-size:20px">${game}</h2><p style="margin:0;font-size:14px">${title}</p><p style="margin:12px 0 0;color:#6841c6;font-size:16px;font-weight:700">Número: ${price}</p></div><a href="${raffleUrl}" style="display:inline-block;margin-top:8px;padding:12px 18px;border-radius:9px;background:#c7ff4b;color:#202718;text-decoration:none;font-weight:700">Ver sorteio</a><p style="margin-top:28px;font-size:11px;color:#777387">Gamer Lucky · Sua próxima fase começa aqui.</p></td></tr></table></body></html>`,
  };
}

export async function announceNewRaffle(raffle: NewRaffle) {
  if (!isEmailConfigured()) {
    console.error("New raffle announcement skipped: email provider is not configured.", {
      raffleId: raffle.id,
      provider: process.env.EMAIL_PROVIDER ?? "unset",
    });
    return;
  }

  const pageSize = 100;
  const concurrency = 5;
  let cursor: string | undefined;
  let sentCount = 0;
  let failedCount = 0;

  while (true) {
    const recipients = await db.user.findMany({
      where: {
        role: "USER",
        createdAt: { lte: raffle.createdAt },
        ...(cursor ? { id: { gt: cursor } } : {}),
      },
      orderBy: { id: "asc" },
      take: pageSize,
      select: { id: true, name: true, email: true },
    });
    if (!recipients.length) break;
    cursor = recipients[recipients.length - 1].id;

    for (let offset = 0; offset < recipients.length; offset += concurrency) {
      const batch = recipients.slice(offset, offset + concurrency);
      const results = await Promise.allSettled(batch.map(async (recipient) => {
        const personalized = newRaffleEmail(raffle, recipient.name);
        await sendBrandedEmail({ to: recipient.email, ...personalized });
      }));
      for (const result of results) {
        if (result.status === "fulfilled") sentCount += 1;
        else failedCount += 1;
      }
    }
    if (recipients.length < pageSize) break;
  }

  if (failedCount) {
    console.error("Some new raffle announcement emails failed.", {
      raffleId: raffle.id,
      provider: process.env.EMAIL_PROVIDER,
      sentCount,
      failedCount,
    });
  }
}
