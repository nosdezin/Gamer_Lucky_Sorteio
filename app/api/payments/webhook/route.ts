import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  getLivePixAccountId,
  getLivePixPayment,
  livePixPaymentMatches,
  parseLivePixPaymentEvent,
} from "@/lib/payments";

export async function POST(request: NextRequest) {
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > 16_384) {
    return NextResponse.json({ error: "Notificação muito grande." }, { status: 413 });
  }
  let eventBody: unknown;
  try {
    eventBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Notificação inválida." }, { status: 400 });
  }
  const event = parseLivePixPaymentEvent(eventBody);
  if (!event) return NextResponse.json({ error: "Notificação inválida." }, { status: 400 });
  if (!process.env.LIVEPIX_CLIENT_ID?.trim() || event.clientId !== process.env.LIVEPIX_CLIENT_ID.trim()) {
    console.warn("LivePix webhook application mismatch.", { reason: "client_id_mismatch" });
    return NextResponse.json({ error: "Notificação não autorizada." }, { status: 401 });
  }

  try {
    const accountId = await getLivePixAccountId();
    if (event.userId !== accountId) {
      console.warn("LivePix webhook account mismatch.", { reason: "account_id_mismatch" });
      return NextResponse.json({ error: "Notificação não autorizada." }, { status: 401 });
    }

    const providerPayment = await getLivePixPayment(event.paymentId);
    if (providerPayment.id !== event.paymentId ||
        providerPayment.reference !== event.reference) {
      console.warn("LivePix payment notification did not match the provider record.", {
        reason: "provider_payment_mismatch",
      });
      return NextResponse.json({ ok: true });
    }
    const payment = await db.payment.findFirst({
      where: { provider: "LIVEPIX", providerId: providerPayment.reference },
      include: { entries: true, entry: true },
    });
    if (!payment || payment.status !== "PENDING" ||
        !payment.providerId ||
        !livePixPaymentMatches(providerPayment, payment.providerId, payment.amountCents)) {
      return NextResponse.json({ ok: true });
    }
    const entryIds = payment.entries.length
      ? payment.entries.map((entry) => entry.id)
      : payment.entry ? [payment.entry.id] : [];
    if (!entryIds.length) return NextResponse.json({ ok: true });

    await db.$transaction(async (transaction) => {
      const changed = await transaction.payment.updateMany({
        where: {
          id: payment.id,
          provider: "LIVEPIX",
          providerId: providerPayment.reference,
          status: "PENDING",
        },
        data: { status: "PAID" },
      });
      if (!changed.count) return;
      await transaction.entry.updateMany({
        where: { id: { in: entryIds }, status: "PENDING" },
        data: { status: "PAID" },
      });
    });
    return NextResponse.json({ ok: true });
  } catch {
    console.error("LivePix webhook could not verify the payment with the provider.", {
      operation: "verify_webhook_payment",
    });
    return NextResponse.json({ error: "Não foi possível verificar o pagamento agora." }, { status: 502 });
  }
}
