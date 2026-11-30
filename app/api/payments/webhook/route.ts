import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { verifyAbacatePayWebhook } from "@/lib/payments";

export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  if (!verifyAbacatePayWebhook(
    rawBody,
    request.headers.get("x-webhook-secret") ?? new URL(request.url).searchParams.get("webhookSecret"),
    request.headers.get("x-webhook-signature"),
  )) {
    return NextResponse.json({ error: "Assinatura inválida." }, { status: 401 });
  }
  let body: unknown;
  try { body = JSON.parse(rawBody); } catch { return NextResponse.json({ error: "JSON inválido." }, { status: 400 }); }
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Evento inválido." }, { status: 400 });
  const event = body as Record<string, unknown>;
  if (typeof event.event !== "string" || !["transparent.completed", "transparent.refunded", "transparent.disputed", "transparent.lost"].includes(event.event)) {
    return NextResponse.json({ error: "Evento inválido." }, { status: 400 });
  }
  const data = event.data;
  if (!data || typeof data !== "object") return NextResponse.json({ error: "Evento inválido." }, { status: 400 });
  const transparent = (data as Record<string, unknown>).transparent;
  if (!transparent || typeof transparent !== "object") return NextResponse.json({ error: "Evento inválido." }, { status: 400 });
  const transparentData = transparent as Record<string, unknown>;
  const paymentId = typeof transparentData.externalId === "string"
    ? transparentData.externalId
    : typeof transparentData.metadata === "object" && transparentData.metadata
      ? ((transparentData.metadata as Record<string, unknown>).paymentId as string | undefined)
      : undefined;
  if (!paymentId) return NextResponse.json({ error: "Evento sem referência interna." }, { status: 400 });
  try {
    await db.$transaction(async (transaction) => {
      const payment = await transaction.payment.findUnique({ where: { id: paymentId }, include: { entries: true, entry: true } });
      if (!payment || payment.status !== "PENDING") return;
      const entryIds = payment.entries.length
        ? payment.entries.map((entry) => entry.id)
        : payment.entry
          ? [payment.entry.id]
          : [];
      if (entryIds.length === 0) return;
      if (event.event === "transparent.completed") {
        await transaction.payment.update({ where: { id: payment.id }, data: { status: "PAID" } });
        await transaction.entry.updateMany({ where: { id: { in: entryIds } }, data: { status: "PAID" } });
      } else if (event.event === "transparent.refunded" || event.event === "transparent.disputed" || event.event === "transparent.lost") {
        await transaction.payment.update({ where: { id: payment.id }, data: { status: "FAILED" } });
        if (event.event !== "transparent.disputed") await transaction.entry.deleteMany({ where: { id: { in: entryIds } } });
      }
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Payment webhook processing failed", error);
    return NextResponse.json({ error: "Não foi possível processar o evento." }, { status: 500 });
  }
}
