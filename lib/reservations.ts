import { db } from "@/lib/db";
import {
  cancelStripePaymentIntent,
  getStripePaymentIntent,
  isStripeCreationPending,
  refundStripePaymentIntent,
  stripePaymentMatches,
} from "@/lib/payments";

type ExpiringPayment = {
  id: string;
  userId: string | null;
  raffleId: string | null;
  amountCents: number;
  status: string;
  provider: string | null;
  providerId: string | null;
  expiredAt: Date | null;
};

type ExpiringEntry = {
  id: string;
  raffleId: string;
  paymentId: string | null;
  userId: string;
  status: "PENDING" | "PAID";
  expiresAt: Date | null;
  payment: ExpiringPayment | null;
  paymentBatch: ExpiringPayment | null;
};

export function getReservationDeadline(createdAt: Date, endsAt: Date | null) {
  return new Date(Math.min(
    createdAt.getTime() + 3 * 24 * 60 * 60 * 1000,
    endsAt?.getTime() ?? Number.POSITIVE_INFINITY,
  ));
}

export async function expirePendingReservations(
  now = new Date(),
  scope: { userId?: string; raffleId?: string } = {},
) {
  const expiredEntries = await db.entry.findMany({
    where: { status: "PENDING", expiresAt: { lte: now }, ...scope },
    include: { paymentBatch: true, payment: true },
    orderBy: { expiresAt: "asc" },
  }) as ExpiringEntry[];
  const paymentIds = [...new Set(expiredEntries.map((entry) => entry.paymentBatch?.id ?? entry.payment?.id).filter((id): id is string => Boolean(id)))];
  let releasedEntries = 0;
  let refundPending = 0;
  let blockedPayments = 0;

  for (const paymentId of paymentIds) {
    const payment = expiredEntries.find((entry) => entry.paymentBatch?.id === paymentId)?.paymentBatch
      ?? expiredEntries.find((entry) => entry.payment?.id === paymentId)?.payment;
    if (!payment || payment.status === "PAID" || payment.status === "REFUNDED") continue;
    const allEntries = await db.entry.findMany({
      where: { paymentId, status: "PENDING" },
      select: { id: true, expiresAt: true, raffleId: true, userId: true },
    });
    if (!allEntries.length || allEntries.some((entry) => !entry.expiresAt || entry.expiresAt > now)) continue;

    try {
      if (payment.provider !== "STRIPE") {
        blockedPayments += 1;
        continue;
      }
      if (!payment.providerId) {
        await db.$transaction(async (transaction) => {
          const changed = await transaction.payment.updateMany({
            where: { id: payment.id, status: "PENDING", providerId: null },
            data: { status: "FAILED", expiredAt: now },
          });
          if (changed.count) {
            releasedEntries += (await transaction.entry.deleteMany({
              where: { id: { in: allEntries.map((entry) => entry.id) }, status: "PENDING" },
            })).count;
          }
        });
        continue;
      }
      if (isStripeCreationPending(payment.providerId)) {
        blockedPayments += 1;
        continue;
      }
      let intent = await getStripePaymentIntent(payment.providerId);
      if (!stripePaymentMatches(intent, payment)) {
        blockedPayments += 1;
        continue;
      }
      if (intent.status === "succeeded") {
        const latestDeadline = Math.min(...allEntries.map((entry) => entry.expiresAt!.getTime()));
        if (!intent.succeededAt) {
          blockedPayments += 1;
          continue;
        }
        if (intent.succeededAt.getTime() <= latestDeadline) {
          await db.$transaction(async (transaction) => {
            const changed = await transaction.payment.updateMany({
              where: { id: payment.id, status: "PENDING" },
              data: { status: "PAID" },
            });
            if (changed.count) {
              await transaction.entry.updateMany({
                where: { id: { in: allEntries.map((entry) => entry.id) }, status: "PENDING" },
                data: { status: "PAID" },
              });
            }
          }, { isolationLevel: "Serializable" });
          continue;
        }
        await db.payment.updateMany({
          where: { id: payment.id, status: { in: ["PENDING", "REFUND_PENDING"] } },
          data: { status: "REFUND_PENDING", expiredAt: now },
        });
        const refund = await refundStripePaymentIntent(intent.id, payment.id);
        if (refund.status === "succeeded") {
          await db.$transaction(async (transaction) => {
            const changed = await transaction.payment.updateMany({
              where: { id: payment.id, status: "REFUND_PENDING" },
              data: { status: "REFUNDED", expiredAt: now },
            });
            if (changed.count) {
              releasedEntries += (await transaction.entry.deleteMany({
                where: { id: { in: allEntries.map((entry) => entry.id) }, status: "PENDING" },
              })).count;
            }
          }, { isolationLevel: "Serializable" });
        } else {
          refundPending += 1;
        }
        continue;
      }
      if (intent.status !== "canceled") intent = await cancelStripePaymentIntent(intent.id);
      if (intent.status !== "canceled" || !stripePaymentMatches(intent, payment)) {
        blockedPayments += 1;
        continue;
      }
      await db.$transaction(async (transaction) => {
        const changed = await transaction.payment.updateMany({
          where: { id: payment.id, status: "PENDING", providerId: intent.id },
          data: { status: "FAILED", expiredAt: now },
        });
        if (changed.count) {
          releasedEntries += (await transaction.entry.deleteMany({
            where: { id: { in: allEntries.map((entry) => entry.id) }, status: "PENDING" },
          })).count;
        }
      }, { isolationLevel: "Serializable" });
    } catch (error) {
      blockedPayments += 1;
      console.error("Expired raffle reservation could not be reconciled.", {
        operation: "expire_reservation",
        errorType: error instanceof Error ? error.name : "unknown",
      });
    }
  }
  return { releasedEntries, refundPending, blockedPayments };
}
