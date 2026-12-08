import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { requireAdmin } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { db } from "@/lib/db";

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
    if (payments.some((payment) => payment.status === "PENDING" && payment.providerId)) {
      return NextResponse.json({
        error: "Uma cobrança Pix ainda está ativa e não pode ser cancelada pela aplicação; o sorteio continua aberto.",
      }, { status: 409 });
    }
    await db.$transaction(async (transaction) => {
      const current = await transaction.raffle.findUnique({ where: { id }, include: { entries: { select: { status: true } } } });
      if (!current || current.status !== "OPEN" || current.entries.some((entry) => entry.status === "PAID")) {
        throw new Error("RAFFLE_CHANGED");
      }
      for (const payment of payments) {
        await transaction.payment.updateMany({
          where: { id: payment.id, status: "PENDING", providerId: null },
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
