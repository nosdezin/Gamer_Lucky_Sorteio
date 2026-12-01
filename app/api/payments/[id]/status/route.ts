import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import {
  findReceivedLivePixPayment,
  isLivePixCreationPending,
  livePixPaymentMatches,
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

    if (payment.status === "PENDING" && payment.provider === "LIVEPIX" &&
        payment.providerId && !isLivePixCreationPending(payment.providerId)) {
      const receivedPayment = await findReceivedLivePixPayment(payment.providerId);
      if (receivedPayment && livePixPaymentMatches(receivedPayment, payment.providerId, payment.amountCents)) {
        await db.$transaction(async (transaction) => {
          const changed = await transaction.payment.updateMany({
            where: {
              id: payment.id,
              provider: "LIVEPIX",
              providerId: receivedPayment.reference,
              status: "PENDING",
            },
            data: { status: "PAID" },
          });
          if (!changed.count) return;
          const entryIds = [
            ...payment.entries.map((entry) => entry.id),
            ...(payment.entry ? [payment.entry.id] : []),
          ];
          if (entryIds.length) {
            await transaction.entry.updateMany({
              where: { id: { in: entryIds }, status: "PENDING" },
              data: { status: "PAID" },
            });
          }
        });
        const refreshed = await db.payment.findUnique({ where: { id: payment.id }, select: { status: true } });
        return NextResponse.json({ status: refreshed?.status ?? payment.status });
      }
    }
    return NextResponse.json({ status: payment.status });
  } catch (error) {
    return errorResponse(error);
  }
}
