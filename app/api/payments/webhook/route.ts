import { NextRequest, NextResponse } from "next/server";
import Stripe from "stripe";
import { db } from "@/lib/db";
import { getStripePaymentIntent, stripePaymentMatches, verifyStripeWebhook } from "@/lib/payments";

export async function POST(request: NextRequest) {
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > 65_536) {
    return NextResponse.json({ error: "Notificação muito grande." }, { status: 413 });
  }
  const rawBody = await request.text();
  if (rawBody.length > 65_536) return NextResponse.json({ error: "Notificação muito grande." }, { status: 413 });

  let event: Stripe.Event;
  try {
    event = await verifyStripeWebhook(rawBody, request.headers.get("stripe-signature"));
  } catch (error) {
    if (error instanceof Error && error.message === "STRIPE_WEBHOOK_NOT_CONFIGURED") {
      return NextResponse.json({ error: "Webhook Stripe não configurado." }, { status: 503 });
    }
    console.warn("Stripe webhook signature verification failed.");
    return NextResponse.json({ error: "Assinatura da notificação inválida." }, { status: 400 });
  }

  if (!["payment_intent.succeeded", "payment_intent.canceled", "payment_intent.payment_failed"].includes(event.type)) {
    return NextResponse.json({ received: true });
  }
  if (event.type === "payment_intent.payment_failed") {
    return NextResponse.json({ received: true });
  }
  const eventIntent = event.data.object;
  if (!("id" in eventIntent) || typeof eventIntent.id !== "string" ||
      !eventIntent.id.startsWith("pi_")) {
    return NextResponse.json({ received: true });
  }

  try {
    const intent = await getStripePaymentIntent(eventIntent.id);
    const payment = await db.payment.findFirst({
      where: { provider: "STRIPE", providerId: intent.id },
      include: { entries: true, entry: true },
    });
    if (!payment || !stripePaymentMatches(intent, payment)) return NextResponse.json({ received: true });

    if (intent.status === "succeeded" && intent.amountReceived === payment.amountCents) {
      const entryIds = payment.entries.length
        ? payment.entries.map((entry) => entry.id)
        : payment.entry ? [payment.entry.id] : [];
      if (!entryIds.length) return NextResponse.json({ received: true });
      await db.$transaction(async (transaction) => {
        const changed = await transaction.payment.updateMany({
          where: { id: payment.id, provider: "STRIPE", providerId: intent.id, status: "PENDING" },
          data: { status: "PAID" },
        });
        if (changed.count) {
          await transaction.entry.updateMany({
            where: { id: { in: entryIds }, status: "PENDING" },
            data: { status: "PAID" },
          });
        }
      });
    } else if (intent.status === "canceled") {
      await db.$transaction(async (transaction) => {
        const changed = await transaction.payment.updateMany({
          where: { id: payment.id, provider: "STRIPE", providerId: intent.id, status: "PENDING" },
          data: { status: "FAILED", entryId: null },
        });
        if (changed.count) {
          await transaction.entry.deleteMany({
            where: {
              userId: payment.userId ?? undefined,
              status: "PENDING",
              OR: [
                { paymentId: payment.id },
                ...(payment.entryId ? [{ id: payment.entryId }] : []),
              ],
            },
          });
        }
      });
    }
    return NextResponse.json({ received: true });
  } catch {
    console.error("Stripe webhook payment reconciliation failed.", {
      operation: "reconcile_payment_intent",
      eventType: event.type,
    });
    return NextResponse.json({ error: "Falha temporária ao reconciliar o pagamento." }, { status: 500 });
  }
}
