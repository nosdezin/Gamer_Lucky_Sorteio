import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { errorResponse } from "@/lib/http";

type PendingPayment = {
  id: string;
  status: string;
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
      where: { userId: user.id, status: "PENDING", raffleId },
      include: { paymentBatch: true, payment: true },
    });
    if (!entries.length) {
      return NextResponse.json({ error: "Você não tem números aguardando pagamento.", cancelledEntries: 0 }, { status: 409 });
    }

    const payments = [...new Map(entries
      .flatMap((entry) => [entry.paymentBatch, entry.payment])
      .filter((payment): payment is NonNullable<typeof payment> => Boolean(payment))
      .map((payment) => [payment.id, payment])).values()] as PendingPayment[];
    const blockedPaymentIds = payments
      .filter((payment) => payment.status === "PENDING" && Boolean(payment.providerId))
      .map((payment) => payment.id);

    const outcome = await db.$transaction(async (transaction) => {
      let cancelledEntries = 0;
      const localPayments = payments.filter((payment) =>
        payment.status === "FAILED" || (payment.status === "PENDING" && !payment.providerId),
      );
      for (const payment of localPayments) {
        const current = await transaction.payment.findUnique({ where: { id: payment.id } });
        if (!current || current.providerId || !["PENDING", "FAILED"].includes(current.status)) continue;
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
        error: "Uma cobrança Pix ainda está ativa e não pode ser cancelada pelo site; os números vinculados foram mantidos.",
        cancelledEntries: outcome.cancelledEntries,
        blockedPayments: blockedPaymentIds.length,
      }, { status: 409 });
    }
    return NextResponse.json({ ok: true, ...outcome });
  } catch (error) {
    return errorResponse(error);
  }
}
