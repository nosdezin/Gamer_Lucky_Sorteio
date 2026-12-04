import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import {
  getStripePaymentIntent,
  isStripeCreationPending,
  stripePaymentMatches,
} from "@/lib/payments";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser();
    const { id } = await params;
    const payment = await db.payment.findUnique({
      where: { id },
      include: { entries: { select: { id: true, userId: true } }, entry: { select: { id: true, userId: true } } },
    });
    if (!payment || (payment.userId && payment.userId !== user.id) ||
        payment.entries.some((entry) => entry.userId !== user.id) ||
        (payment.entry && payment.entry.userId !== user.id) ||
        (!payment.userId && !payment.entries.some((entry) => entry.userId === user.id) && payment.entry?.userId !== user.id)) {
      return NextResponse.json({ error: "Cobrança não encontrada." }, { status: 404 });
    }

    if (payment.status !== "PENDING" || payment.provider !== "STRIPE" ||
        !payment.providerId || isStripeCreationPending(payment.providerId)) {
      return NextResponse.json({ status: payment.status });
    }

    const intent = await getStripePaymentIntent(payment.providerId);
    if (!stripePaymentMatches(intent, payment)) {
      console.error("Stripe PaymentIntent did not match the local payment.", { operation: "status_reconciliation" });
      return NextResponse.json({ error: "Não foi possível verificar esta cobrança." }, { status: 502 });
    }
    return NextResponse.json({
      status: payment.status,
      ...(payment.status === "PENDING" && intent.clientSecret &&
        intent.status !== "succeeded" && intent.status !== "canceled"
        ? {
          clientSecret: intent.clientSecret,
          paymentMethodTypes: intent.paymentMethodTypes,
        }
        : {}),
    });
  } catch (error) {
    return errorResponse(error);
  }
}
