import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { requestSyncPayRefund, SyncPayError } from "@/lib/payments";

export async function POST(request: NextRequest) {
  try {
    const user = await requireUser();
    const body = await request.json().catch(() => ({})) as { paymentId?: unknown };
    if (typeof body.paymentId !== "string" || !body.paymentId) {
      return NextResponse.json({ error: "Informe o pagamento a reembolsar." }, { status: 400 });
    }
    const payment = await db.payment.findUnique({
      where: { id: body.paymentId },
      include: { entries: true, entry: true },
    });
    if (!payment || (payment.userId && payment.userId !== user.id) ||
        [...payment.entries, ...(payment.entry ? [payment.entry] : [])].some((entry) => entry.userId !== user.id)) {
      return NextResponse.json({ error: "Pagamento não encontrado." }, { status: 404 });
    }
    if (payment.status !== "PAID" || payment.provider !== "SYNCPAY" || !payment.providerId) {
      return NextResponse.json({ error: "Somente cobranças Pix SyncPay pagas podem ser reembolsadas." }, { status: 409 });
    }
    const entries = [...payment.entries, ...(payment.entry ? [payment.entry] : [])];
    const raffleIds = [...new Set(entries.map((entry) => entry.raffleId))];
    const raffleId = payment.raffleId ?? raffleIds[0];
    if (!entries.length || !raffleId || raffleIds.length !== 1 || raffleIds[0] !== raffleId || entries.some((entry) => entry.status !== "PAID")) {
      return NextResponse.json({ error: "O lote não está em estado íntegro para reembolso. Contate o suporte." }, { status: 409 });
    }
    const raffle = await db.raffle.findUnique({ where: { id: raffleId }, select: { status: true } });
    if (!raffle || raffle.status !== "OPEN") {
      return NextResponse.json({ error: "O reembolso só pode ser solicitado enquanto o sorteio estiver em andamento." }, { status: 409 });
    }
    await db.$transaction(async (transaction) => {
      const currentRaffle = await transaction.raffle.findUnique({ where: { id: raffleId }, select: { status: true } });
      if (!currentRaffle || currentRaffle.status !== "OPEN") throw new Error("RAFFLE_CLOSED");
      const currentEntries = await transaction.entry.findMany({
        where: { paymentId: payment.id },
        select: { id: true, raffleId: true, status: true, userId: true },
      });
      if (!currentEntries.length || currentEntries.some((entry) =>
        entry.raffleId !== raffleId || entry.status !== "PAID" || entry.userId !== user.id,
      )) throw new Error("PAYMENT_BATCH_CHANGED");
      const claimed = await transaction.payment.updateMany({
        where: {
          id: payment.id,
          status: "PAID",
          provider: "SYNCPAY",
          providerId: payment.providerId,
          providerRefundId: null,
        },
        data: { status: "REFUND_PENDING" },
      });
      if (claimed.count !== 1) throw new Error("PAYMENT_BATCH_CHANGED");
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    let refund;
    try {
      refund = await requestSyncPayRefund(payment.providerId);
    } catch (error) {
      if (error instanceof SyncPayError && error.statusCode !== null &&
          error.statusCode >= 400 && error.statusCode < 500 &&
          error.code !== "refund_request_in_progress" && error.code !== "transaction_already_refunded") {
        await db.payment.updateMany({
          where: { id: payment.id, status: "REFUND_PENDING", providerRefundId: null },
          data: { status: "PAID" },
        });
        return NextResponse.json({ error: "A SyncPay recusou a solicitação de reembolso. Seus números continuam pagos e reservados." }, { status: 502 });
      }
      console.error("SyncPay refund request could not be confirmed.", { operation: "request_refund" });
      return NextResponse.json({
        error: "A solicitação pode estar em análise pela SyncPay. Não solicite novamente; seus números permanecem protegidos até a reconciliação.",
        status: "REFUND_PENDING",
      }, { status: 202 });
    }

    await db.payment.updateMany({
      where: { id: payment.id, status: "REFUND_PENDING", providerId: payment.providerId },
      data: { providerRefundId: refund.code },
    });
    return NextResponse.json({
      status: "REFUND_PENDING",
      message: "Solicitação enviada à SyncPay. O reembolso depende de aprovação.",
    }, { status: 202 });
  } catch (error) {
    if (error instanceof Error && error.message === "RAFFLE_CLOSED") {
      return NextResponse.json({ error: "O sorteio foi finalizado antes da solicitação de reembolso." }, { status: 409 });
    }
    if (error instanceof Error && error.message === "PAYMENT_BATCH_CHANGED") {
      return NextResponse.json({ error: "O lote de números mudou ou já possui uma solicitação de reembolso. Atualize o painel." }, { status: 409 });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return NextResponse.json({ error: "O sorteio ou pagamento mudou ao mesmo tempo. Atualize o painel." }, { status: 409 });
    }
    return errorResponse(error);
  }
}
