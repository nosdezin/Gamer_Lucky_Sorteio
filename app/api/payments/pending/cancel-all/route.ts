import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import {
  cancelMercadoPagoOrder,
  getMercadoPagoApiReadiness,
  isMercadoPagoApiConfigured,
  isMercadoPagoOrderPaid,
} from "@/lib/payments";

type PendingPayment = {
  id: string;
  amountCents: number;
  status: string;
  providerId: string | null;
  entryId: string | null;
};

function orderTotalMatches(orderTotal: string | undefined, amountCents: number) {
  return orderTotal === (amountCents / 100).toFixed(2);
}

export async function POST() {
  try {
    const user = await requireUser();
    const entries = await db.entry.findMany({
      where: { userId: user.id, status: "PENDING" },
      include: { paymentBatch: true, payment: true },
    });
    if (!entries.length) {
      return NextResponse.json({ error: "Você não tem números aguardando pagamento.", cancelledEntries: 0 }, { status: 409 });
    }

    const payments = [...new Map(entries
      .flatMap((entry) => [entry.paymentBatch, entry.payment])
      .filter((payment): payment is NonNullable<typeof payment> => Boolean(payment))
      .map((payment) => [payment.id, payment])).values()] as PendingPayment[];
    const paymentsWithOrders = payments.filter((payment) => payment.status === "PENDING" && payment.providerId);
    if (paymentsWithOrders.length && !isMercadoPagoApiConfigured()) {
      const readiness = getMercadoPagoApiReadiness();
      return NextResponse.json({
        error: `Não é possível cancelar as cobranças Pix externas enquanto faltar ${readiness.missingEnvironmentVariables.join(" e ")}.`,
        missingEnvironmentVariables: readiness.missingEnvironmentVariables,
      }, { status: 503 });
    }

    const cancelledPaymentIds: string[] = [];
    const blockedPaymentIds: string[] = [];
    const paidPaymentIds: string[] = [];
    for (const payment of paymentsWithOrders) {
      try {
        const order = await cancelMercadoPagoOrder(payment.providerId!);
        const isCancelled = order.id === payment.providerId &&
          order.external_reference === payment.id &&
          ["canceled", "cancelled"].includes(order.status ?? "");
        if (isCancelled) {
          cancelledPaymentIds.push(payment.id);
          continue;
        }
        if (order.id === payment.providerId && order.external_reference === payment.id &&
            orderTotalMatches(order.total_amount, payment.amountCents) &&
            isMercadoPagoOrderPaid(order, payment.amountCents)) {
          paidPaymentIds.push(payment.id);
          continue;
        }
        blockedPaymentIds.push(payment.id);
        console.warn("Mercado Pago order could not be cancelled by the customer.", {
          operation: "cancel_pending_payment",
          paymentId: payment.id,
          providerStatus: order.status ?? "unknown",
        });
      } catch (error) {
        blockedPaymentIds.push(payment.id);
        console.error("Could not cancel pending Mercado Pago Order.", {
          operation: "cancel_pending_payment",
          paymentId: payment.id,
          errorType: error instanceof Error && error.name === "AbortError" ? "timeout" : "request_failed",
        });
      }
    }

    const outcome = await db.$transaction(async (transaction) => {
      let confirmed = 0;
      for (const paymentId of paidPaymentIds) {
        const payment = await transaction.payment.findUnique({ where: { id: paymentId } });
        if (!payment || payment.status !== "PENDING") continue;
        const changed = await transaction.payment.updateMany({
          where: { id: payment.id, status: "PENDING" },
          data: { status: "PAID" },
        });
        if (!changed.count) continue;
        const batchEntries = await transaction.entry.updateMany({
          where: { paymentId: payment.id, status: "PENDING" },
          data: { status: "PAID" },
        });
        confirmed += batchEntries.count;
        if (payment.entryId) {
          const legacyEntry = await transaction.entry.updateMany({
            where: { id: payment.entryId, status: "PENDING" },
            data: { status: "PAID" },
          });
          confirmed += legacyEntry.count;
        }
      }

        const safeToRelease = payments.filter((payment) =>
          payment.status === "FAILED" ||
          (payment.status === "PENDING" && (!payment.providerId || cancelledPaymentIds.includes(payment.id))),
        );
      let removed = 0;
      for (const candidate of safeToRelease) {
        const payment = await transaction.payment.findUnique({ where: { id: candidate.id } });
          if (!payment || !["PENDING", "FAILED"].includes(payment.status)) continue;
          if (payment.status === "PENDING") {
            const changed = await transaction.payment.updateMany({
              where: { id: payment.id, status: "PENDING" },
              data: { status: "FAILED", entryId: null },
            });
            if (!changed.count) continue;
          }
        const entriesForPayment = await transaction.entry.findMany({
          where: {
            userId: user.id,
            status: "PENDING",
            OR: [
              { paymentId: payment.id },
              ...(payment.entryId ? [{ id: payment.entryId }] : []),
            ],
          },
          select: { id: true },
        });
        if (entriesForPayment.length) {
          const deletion = await transaction.entry.deleteMany({
            where: { id: { in: entriesForPayment.map((entry) => entry.id) }, userId: user.id, status: "PENDING" },
          });
          removed += deletion.count;
        }
      }
      const unlinkedEntryIds = entries
        .filter((entry) => !entry.paymentBatch && !entry.payment)
        .map((entry) => entry.id);
      if (unlinkedEntryIds.length) {
        const deletion = await transaction.entry.deleteMany({
          where: {
            id: { in: unlinkedEntryIds },
            userId: user.id,
            status: "PENDING",
            paymentId: null,
            payment: { is: null },
          },
        });
        removed += deletion.count;
      }
      return { removed, confirmed };
    });

    if (blockedPaymentIds.length) {
      return NextResponse.json({
        error: "Algumas cobranças ainda não podem ser canceladas pelo Mercado Pago. Elas continuam reservadas; atualize o painel para conferir o status.",
        cancelledEntries: outcome.removed,
        confirmedEntries: outcome.confirmed,
        blockedPayments: blockedPaymentIds.length,
      }, { status: 409 });
    }
    return NextResponse.json({ ok: true, cancelledEntries: outcome.removed, confirmedEntries: outcome.confirmed });
  } catch (error) {
    return errorResponse(error);
  }
}
