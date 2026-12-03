import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import {
  cancelStripePaymentIntent,
  getStripePaymentIntent,
  isStripeCreationPending,
  stripePaymentMatches,
  type StripePaymentIntent,
} from "@/lib/payments";

type PendingPayment = {
  id: string;
  userId: string | null;
  amountCents: number;
  status: string;
  provider: string | null;
  providerId: string | null;
  entryId: string | null;
};

export async function POST(request: NextRequest) {
  try {
    const user = await requireUser();
    const body = await request.json().catch(() => ({})) as { raffleId?: unknown };
    const raffleId = typeof body.raffleId === "string" && body.raffleId.trim() ? body.raffleId : undefined;
    if (!raffleId) {
      return NextResponse.json({ error: "Informe o sorteio cujas reservas serão canceladas.", cancelledEntries: 0 }, { status: 400 });
    }
    const entries = await db.entry.findMany({
      where: { userId: user.id, status: "PENDING", ...(raffleId ? { raffleId } : {}) },
      include: { paymentBatch: true, payment: true },
    });
    if (!entries.length) {
      return NextResponse.json({ error: "Você não tem números aguardando pagamento.", cancelledEntries: 0 }, { status: 409 });
    }

    const payments = [...new Map(entries
      .flatMap((entry) => [entry.paymentBatch, entry.payment])
      .filter((payment): payment is NonNullable<typeof payment> => Boolean(payment))
      .map((payment) => [payment.id, payment])).values()] as PendingPayment[];
    const cancelled: Array<{ payment: PendingPayment; intent: StripePaymentIntent }> = [];
    const blockedPaymentIds: string[] = [];

    for (const payment of payments) {
      if (payment.status !== "PENDING" || !payment.providerId) continue;
      if (payment.provider !== "STRIPE" || isStripeCreationPending(payment.providerId)) {
        blockedPaymentIds.push(payment.id);
        continue;
      }
      try {
        let intent = await getStripePaymentIntent(payment.providerId);
        if (!stripePaymentMatches(intent, payment) || intent.status === "succeeded") {
          blockedPaymentIds.push(payment.id);
          continue;
        }
        if (intent.status !== "canceled") {
          intent = await cancelStripePaymentIntent(payment.providerId);
        }
        if (intent.status === "canceled" && stripePaymentMatches(intent, payment)) {
          cancelled.push({ payment, intent });
        } else {
          blockedPaymentIds.push(payment.id);
        }
      } catch {
        blockedPaymentIds.push(payment.id);
        console.error("Stripe payment could not be reconciled or canceled.", {
          operation: "cancel_pending_payment",
        });
      }
    }

    const outcome = await db.$transaction(async (transaction) => {
      let cancelledEntries = 0;
      for (const { payment, intent } of cancelled) {
        const changed = await transaction.payment.updateMany({
          where: { id: payment.id, provider: "STRIPE", providerId: intent.id, status: "PENDING" },
          data: { status: "FAILED", entryId: null },
        });
        if (!changed.count) continue;
        const where = {
          userId: user.id,
          status: "PENDING" as const,
          OR: [
            { paymentId: payment.id },
            ...(payment.entryId ? [{ id: payment.entryId }] : []),
          ],
        };
        cancelledEntries += (await transaction.entry.deleteMany({ where })).count;
      }

      const localPayments = payments.filter((payment) =>
        payment.status === "FAILED" ||
        (payment.status === "PENDING" && !payment.providerId),
      );
      for (const payment of localPayments) {
        const current = await transaction.payment.findUnique({ where: { id: payment.id } });
        if (!current || !["PENDING", "FAILED"].includes(current.status) || current.providerId) continue;
        const legacyEntryId = current.entryId;
        if (current.status === "PENDING") {
          const changed = await transaction.payment.updateMany({
            where: { id: current.id, status: "PENDING", providerId: null },
            data: { status: "FAILED", entryId: null },
          });
          if (!changed.count) continue;
        }
        cancelledEntries += (await transaction.entry.deleteMany({
          where: {
            userId: user.id,
            status: "PENDING",
            OR: [
              { paymentId: current.id },
              ...(legacyEntryId ? [{ id: legacyEntryId }] : []),
            ],
          },
        })).count;
      }

      const unlinkedEntryIds = entries
        .filter((entry) => !entry.paymentBatch && !entry.payment)
        .map((entry) => entry.id);
      if (unlinkedEntryIds.length) {
        cancelledEntries += (await transaction.entry.deleteMany({
          where: {
            id: { in: unlinkedEntryIds },
            userId: user.id,
            status: "PENDING",
            paymentId: null,
            payment: { is: null },
          },
        })).count;
      }
      return { cancelledEntries };
    });

    if (blockedPaymentIds.length) {
      return NextResponse.json({
        error: "Algumas cobranças ainda estão ativas ou não puderam ser canceladas; suas reservas foram mantidas.",
        cancelledEntries: outcome.cancelledEntries,
        blockedPayments: blockedPaymentIds.length,
      }, { status: 409 });
    }
    return NextResponse.json({ ok: true, ...outcome });
  } catch (error) {
    return errorResponse(error);
  }
}
