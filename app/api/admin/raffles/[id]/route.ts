import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { requireAdmin } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { db } from "@/lib/db";
import { cancelStripePaymentIntent, getStripePaymentIntent, isStripeCreationPending, stripePaymentMatches } from "@/lib/payments";

type PendingPayment = {
  id: string;
  userId: string | null;
  raffleId: string | null;
  amountCents: number;
  status: string;
  provider: string | null;
  providerId: string | null;
};

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin();
    const { id } = await params;
    const raffle = await db.raffle.findUnique({
      where: { id },
      include: { entries: { include: { paymentBatch: true, payment: true } } },
    });
    if (!raffle || raffle.status !== "OPEN") {
      return NextResponse.json({ error: "Este sorteio não está aberto para cancelamento." }, { status: 409 });
    }
    if (raffle.entries.some((entry) => entry.status === "PAID")) {
      return NextResponse.json({
        error: "Este sorteio já tem números pagos. Reembolse as cobranças enquanto ele está aberto antes de cancelar.",
      }, { status: 409 });
    }
    const payments = [...new Map(raffle.entries
      .flatMap((entry) => [entry.paymentBatch, entry.payment])
      .filter((payment): payment is NonNullable<typeof payment> => Boolean(payment))
      .map((payment) => [payment.id, payment])).values()] as PendingPayment[];
    const canceledIntents: Array<{ payment: PendingPayment; providerId: string }> = [];
    for (const payment of payments) {
      if (payment.status !== "PENDING" || !payment.providerId) continue;
      if (payment.provider !== "STRIPE" || isStripeCreationPending(payment.providerId)) {
        return NextResponse.json({ error: "Uma cobrança antiga ou em reconciliação impede o cancelamento seguro." }, { status: 409 });
      }
      let intent = await getStripePaymentIntent(payment.providerId);
      if (!stripePaymentMatches(intent, payment) || intent.status === "succeeded") {
        return NextResponse.json({ error: "Uma cobrança pode já ter sido paga. Aguarde a reconciliação antes de cancelar." }, { status: 409 });
      }
      if (intent.status !== "canceled") intent = await cancelStripePaymentIntent(intent.id);
      if (intent.status !== "canceled" || !stripePaymentMatches(intent, payment)) {
        return NextResponse.json({ error: "A Stripe não confirmou o cancelamento de todas as cobranças; o sorteio continua aberto." }, { status: 409 });
      }
      canceledIntents.push({ payment, providerId: intent.id });
    }
    await db.$transaction(async (transaction) => {
      const current = await transaction.raffle.findUnique({ where: { id }, include: { entries: { select: { status: true } } } });
      if (!current || current.status !== "OPEN" || current.entries.some((entry) => entry.status === "PAID")) {
        throw new Error("RAFFLE_CHANGED");
      }
      for (const { payment, providerId } of canceledIntents) {
        await transaction.payment.updateMany({
          where: { id: payment.id, status: "PENDING", provider: "STRIPE", providerId },
          data: { status: "FAILED", entryId: null },
        });
      }
      const pendingIds = raffle.entries.filter((entry) => entry.status === "PENDING").map((entry) => entry.id);
      if (pendingIds.length) {
        await transaction.entry.deleteMany({ where: { id: { in: pendingIds }, raffleId: id, status: "PENDING" } });
      }
      const changed = await transaction.raffle.updateMany({
        where: { id, status: "OPEN" },
        data: { status: "CANCELLED" },
      });
      if (changed.count !== 1) throw new Error("RAFFLE_CHANGED");
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof Error && error.message === "RAFFLE_CHANGED") {
      return NextResponse.json({ error: "O estado do sorteio mudou durante o cancelamento. Atualize e tente novamente." }, { status: 409 });
    }
    return errorResponse(error);
  }
}
