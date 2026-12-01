import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { findReceivedLivePixPayment, livePixPaymentMatches } from "@/lib/payments";

type PendingPayment = {
  id: string;
  amountCents: number;
  status: string;
  provider: string | null;
  providerId: string | null;
  entryId: string | null;
};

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
    const providerPayments = payments.filter((payment) => payment.status === "PENDING" && payment.providerId);
    const paidPaymentIds: string[] = [];
    const blockedPaymentIds: string[] = [];

    for (const payment of providerPayments) {
      if (payment.provider !== "LIVEPIX" || payment.providerId === "livepix:creating") {
        blockedPaymentIds.push(payment.id);
        continue;
      }
      try {
        const received = await findReceivedLivePixPayment(payment.providerId!);
        if (received && livePixPaymentMatches(received, payment.providerId!, payment.amountCents)) {
          paidPaymentIds.push(payment.id);
        } else {
          blockedPaymentIds.push(payment.id);
        }
      } catch {
        blockedPaymentIds.push(payment.id);
        console.error("LivePix payment status could not be reconciled before cancellation.", {
          operation: "cancel_pending_payment",
        });
      }
    }

    const outcome = await db.$transaction(async (transaction) => {
      let confirmed = 0;
      for (const paymentId of paidPaymentIds) {
        const payment = await transaction.payment.findUnique({ where: { id: paymentId } });
        if (!payment || payment.status !== "PENDING") continue;
        const changed = await transaction.payment.updateMany({
          where: { id: payment.id, provider: "LIVEPIX", providerId: payment.providerId, status: "PENDING" },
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
        (payment.status === "PENDING" && !payment.providerId),
      );
      let removed = 0;
      for (const candidate of safeToRelease) {
        const payment = await transaction.payment.findUnique({ where: { id: candidate.id } });
        if (!payment || !["PENDING", "FAILED"].includes(payment.status) || payment.providerId) continue;
        const legacyEntryId = payment.entryId;
        if (payment.status === "PENDING") {
          const changed = await transaction.payment.updateMany({
            where: { id: payment.id, status: "PENDING", providerId: null },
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
              ...(legacyEntryId ? [{ id: legacyEntryId }] : []),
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
        error: "A API LivePix não oferece cancelamento de uma solicitação de pagamento já iniciada. Essas reservas permanecem ativas; pagamentos recebidos foram reconciliados.",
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
