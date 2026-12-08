import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import {
  createSyncPayPixCharge,
  getSyncPayReadiness,
  isSyncPayConfigured,
  isSyncPayCreationPending,
  SYNCPAY_PAYMENT_CREATING,
  SyncPayError,
} from "@/lib/payments";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let claimed = false;
  try {
    const user = await requireUser();
    if (!isSyncPayConfigured()) {
      const readiness = getSyncPayReadiness();
      return NextResponse.json({
        error: `Pagamento indisponível: configure ${readiness.missingEnvironmentVariables.join(" e ")} no servidor.`,
        code: "SYNCPAY_NOT_CONFIGURED",
        missingEnvironmentVariables: readiness.missingEnvironmentVariables,
      }, { status: 503 });
    }

    const payment = await db.payment.findUnique({
      where: { id },
      include: { entries: true, entry: true },
    });
    if (!payment || payment.status !== "PENDING") {
      return NextResponse.json({ error: "Esta cobrança não está disponível para nova tentativa." }, { status: 404 });
    }
    const entries = payment.entries.length ? payment.entries : payment.entry ? [payment.entry] : [];
    if (!entries.length || entries.some((entry) => entry.userId !== user.id) ||
        (payment.userId && payment.userId !== user.id)) {
      return NextResponse.json({ error: "Esta cobrança não pertence à sua conta." }, { status: 404 });
    }
    if (payment.provider === "SYNCPAY" && payment.providerId && !isSyncPayCreationPending(payment.providerId)) {
      return NextResponse.json({ paymentId: payment.id, reused: true });
    }
    if (isSyncPayCreationPending(payment.providerId)) {
      return NextResponse.json({
        error: "A criação desta cobrança não foi confirmada. Não tente gerar outro Pix; contate o suporte para reconciliação.",
      }, { status: 409 });
    }
    if (payment.providerId) {
      return NextResponse.json({ error: "Esta cobrança pertence a uma integração anterior e precisa de revisão manual." }, { status: 409 });
    }

    const claim = await db.payment.updateMany({
      where: { id: payment.id, status: "PENDING", providerId: null },
      data: { provider: "SYNCPAY", providerId: SYNCPAY_PAYMENT_CREATING, userId: user.id },
    });
    if (!claim.count) {
      const current = await db.payment.findUnique({ where: { id: payment.id } });
      if (current?.provider === "SYNCPAY" && current.providerId && current.providerId !== SYNCPAY_PAYMENT_CREATING) {
        return NextResponse.json({ paymentId: payment.id, reused: true });
      }
      return NextResponse.json({ error: "A cobrança mudou durante a operação. Atualize o painel." }, { status: 409 });
    }
    claimed = true;

    const charge = await createSyncPayPixCharge({
      amountCents: payment.amountCents,
      description: `Gamer Lucky - pagamento ${payment.id}`,
      customerName: user.name,
      customerEmail: user.email,
    });
    const saved = await db.payment.updateMany({
      where: {
        id: payment.id,
        status: "PENDING",
        provider: "SYNCPAY",
        providerId: SYNCPAY_PAYMENT_CREATING,
      },
      data: { providerId: charge.providerId, pixCode: charge.pixCode },
    });
    if (!saved.count) {
      console.error("SyncPay Pix charge could not be attached to its local reservation.", {
        operation: "persist_created_payment",
      });
      return NextResponse.json({ error: "A cobrança foi criada, mas a reserva não foi confirmada. Contate o suporte antes de tentar novamente." }, { status: 409 });
    }
    return NextResponse.json({ paymentId: payment.id });
  } catch (error) {
    if (error instanceof SyncPayError && error.statusCode !== null &&
        error.statusCode >= 400 && error.statusCode < 500 && claimed) {
      await db.payment.updateMany({
        where: {
          id,
          status: "PENDING",
          provider: "SYNCPAY",
          providerId: SYNCPAY_PAYMENT_CREATING,
        },
        data: { providerId: null },
      });
      return NextResponse.json({ error: "A SyncPay recusou a criação da cobrança Pix. Confira as credenciais e a aprovação da conta." }, { status: 502 });
    }
    if (error instanceof SyncPayError) {
      return NextResponse.json({
        error: "Não foi possível confirmar se a SyncPay recebeu a solicitação. Seus números continuam reservados; não tente gerar outro Pix e contate o suporte.",
      }, { status: 502 });
    }
    return errorResponse(error);
  }
}
