import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { verifySyncPaySignature } from "@/lib/payments";

export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  if (!verifySyncPaySignature(rawBody, request.headers.get("x-syncpay-signature"))) {
    return NextResponse.json({ error: "Assinatura inválida." }, { status: 401 });
  }
  let body: unknown;
  try { body = JSON.parse(rawBody); } catch { return NextResponse.json({ error: "JSON inválido." }, { status: 400 }); }
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Evento inválido." }, { status: 400 });
  const event = body as Record<string, unknown>;
  if (typeof event.reference_id !== "string" || !["paid", "failed"].includes(String(event.status))) {
    return NextResponse.json({ error: "Evento inválido." }, { status: 400 });
  }
  try {
    await db.$transaction(async (transaction) => {
      const payment = await transaction.payment.findUnique({ where: { id: event.reference_id as string }, include: { entry: true } });
      if (!payment || payment.status !== "PENDING") return;
      if (event.status === "paid") {
        await transaction.payment.update({ where: { id: payment.id }, data: { status: "PAID" } });
        await transaction.entry.update({ where: { id: payment.entryId }, data: { status: "PAID" } });
      } else {
        await transaction.payment.update({ where: { id: payment.id }, data: { status: "FAILED" } });
        await transaction.entry.delete({ where: { id: payment.entryId } });
      }
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Payment webhook processing failed", error);
    return NextResponse.json({ error: "Não foi possível processar o evento." }, { status: 500 });
  }
}
