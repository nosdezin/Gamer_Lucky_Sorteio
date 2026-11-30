import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  getMercadoPagoOrder,
  isMercadoPagoOrderPaid,
  isMercadoPagoOrderTerminalFailure,
  verifyMercadoPagoWebhook,
} from "@/lib/payments";

function amountMatches(amount: unknown, amountCents: number) {
  if (typeof amount !== "string" || !/^\d+(?:\.\d{1,2})?$/.test(amount)) return false;
  const [whole, fraction = ""] = amount.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0")) === amountCents;
}

export async function POST(request: NextRequest) {
  const url = new URL(request.url);
  const dataId = url.searchParams.get("data.id");
  const requestId = request.headers.get("x-request-id");
  const signature = request.headers.get("x-signature");
  if (!verifyMercadoPagoWebhook({
    signature,
    requestId,
    dataId,
  })) {
    console.warn("Mercado Pago webhook authentication failed.", {
      operation: "webhook_signature_validation",
      reason: !process.env.MP_WEBHOOK_SECRET?.trim()
        ? "webhook_secret_not_configured"
        : !signature
          ? "signature_header_missing"
          : "signature_invalid_or_expired",
    });
    return NextResponse.json({ error: "Assinatura inválida." }, { status: 401 });
  }

  const topic = url.searchParams.get("type");
  if (topic && topic !== "order") return NextResponse.json({ ok: true });
  if (!dataId) return NextResponse.json({ error: "Notificação sem ID de Order." }, { status: 400 });

  try {
    const order = await getMercadoPagoOrder(dataId);
    if (order.id !== dataId || typeof order.external_reference !== "string") {
      return NextResponse.json({ error: "Order incompatível." }, { status: 400 });
    }

    await db.$transaction(async (transaction) => {
      const payment = await transaction.payment.findUnique({
        where: { id: order.external_reference },
        include: { entries: true, entry: true },
      });
      if (!payment || payment.status !== "PENDING") return;
      if (payment.providerId && payment.providerId !== order.id) return;
      if (!amountMatches(order.total_amount, payment.amountCents)) return;

      const entries = payment.entries.length ? payment.entries : payment.entry ? [payment.entry] : [];
      if (!entries.length) return;
      const entryIds = entries.map((entry) => entry.id);

      if (isMercadoPagoOrderPaid(order, payment.amountCents)) {
        await transaction.payment.update({
          where: { id: payment.id },
          data: { status: "PAID", providerId: order.id },
        });
        await transaction.entry.updateMany({
          where: { id: { in: entryIds } },
          data: { status: "PAID" },
        });
      } else if (isMercadoPagoOrderTerminalFailure(order)) {
        await transaction.payment.update({
          where: { id: payment.id },
          data: { status: "FAILED", providerId: order.id },
        });
        await transaction.entry.deleteMany({ where: { id: { in: entryIds } } });
      } else if (!payment.providerId) {
        await transaction.payment.update({
          where: { id: payment.id },
          data: { providerId: order.id },
        });
      }
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Mercado Pago webhook order verification failed.", {
      dataId,
      error: error instanceof Error ? error.message : "unknown",
    });
    return NextResponse.json({ error: "Não foi possível verificar a Order agora." }, { status: 502 });
  }
}
