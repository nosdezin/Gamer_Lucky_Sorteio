import { db } from "@/lib/db";
import { getReservationDeadline } from "@/lib/reservation-schedule";

export async function expirePendingReservations(
  now = new Date(),
  scope: { userId?: string; raffleId?: string } = {},
) {
  const pendingEntries = await db.entry.findMany({
    where: { status: "PENDING", ...scope },
    include: { raffle: { select: { endsAt: true } } },
  });
  for (const entry of pendingEntries) {
    const deadline = getReservationDeadline(entry.createdAt, entry.raffle.endsAt);
    if (entry.expiresAt && entry.expiresAt <= deadline) continue;
    await db.entry.updateMany({
      where: { id: entry.id, status: "PENDING", expiresAt: entry.expiresAt },
      data: { expiresAt: deadline },
    });
  }

  const expiredEntries = await db.entry.findMany({
    where: { status: "PENDING", expiresAt: { lte: now }, ...scope },
    include: { paymentBatch: true, payment: true },
    orderBy: { expiresAt: "asc" },
  });
  const paymentIds = [...new Set(expiredEntries.map((entry) => entry.paymentBatch?.id ?? entry.payment?.id).filter((id): id is string => Boolean(id)))];
  let releasedEntries = 0;
  const refundPending = 0;
  let blockedPayments = 0;

  for (const paymentId of paymentIds) {
    const payment = expiredEntries.find((entry) => entry.paymentBatch?.id === paymentId)?.paymentBatch
      ?? expiredEntries.find((entry) => entry.payment?.id === paymentId)?.payment;
    if (!payment || ["PAID", "REFUNDED", "REFUND_PENDING", "DISPUTED"].includes(payment.status)) continue;
    const allEntries = await db.entry.findMany({
      where: { paymentId, status: "PENDING" },
      select: { id: true, expiresAt: true, raffleId: true, userId: true },
    });
    if (!allEntries.length || allEntries.some((entry) => !entry.expiresAt || entry.expiresAt > now)) continue;

    try {
      if (!payment.providerId) {
        await db.$transaction(async (transaction) => {
          if (payment.status === "PENDING") {
            const changed = await transaction.payment.updateMany({
              where: { id: payment.id, status: "PENDING", providerId: null },
              data: { status: "FAILED", expiredAt: now },
            });
            if (!changed.count) return;
          }
          releasedEntries += (await transaction.entry.deleteMany({
            where: { id: { in: allEntries.map((entry) => entry.id) }, status: "PENDING" },
          })).count;
        });
        continue;
      }
      blockedPayments += 1;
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
