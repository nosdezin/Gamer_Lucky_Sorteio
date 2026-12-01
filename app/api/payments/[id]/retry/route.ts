import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import {
  createLivePixPayment,
  getLivePixReadiness,
  isLivePixConfigured,
  isLivePixCreationPending,
  LIVEPIX_PAYMENT_CREATING,
  LivePixApiError,
} from "@/lib/payments";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  let claimedPaymentId: string | null = null;
  try {
    const user = await requireUser();
    const { id } = await params;
    if (!isLivePixConfigured()) {
      const readiness = getLivePixReadiness();
      return NextResponse.json({
        error: `Pagamento indisponível: configure ${readiness.missingEnvironmentVariables.join(" e ")} no servidor.`,
        code: "LIVEPIX_NOT_CONFIGURED",
        missingEnvironmentVariables: readiness.missingEnvironmentVariables,
      }, { status: 503 });
    }

    const payment = await db.payment.findUnique({
      where: { id },
      include: { entries: { include: { raffle: true } }, entry: { include: { raffle: true } } },
    });
    if (!payment || payment.status !== "PENDING") {
      return NextResponse.json({ error: "Esta cobrança não está disponível para nova tentativa." }, { status: 404 });
    }
    const entries = payment.entries.length ? payment.entries : payment.entry ? [payment.entry] : [];
    if (!entries.length || entries.some((entry) => entry.userId !== user.id)) {
      return NextResponse.json({ error: "Esta cobrança não pertence à sua conta." }, { status: 404 });
    }
    if (payment.providerId && payment.provider === "LIVEPIX" &&
        !isLivePixCreationPending(payment.providerId) && payment.pixPayload && payment.qrCodeDataUrl) {
      return NextResponse.json({ paymentId: payment.id, reused: true });
    }
    if (payment.providerId) {
      return NextResponse.json({
        error: isLivePixCreationPending(payment.providerId)
          ? "A solicitação está sendo criada ou precisa de reconciliação pelo suporte. Não tente gerar outra cobrança."
          : "Esta cobrança pertence a uma integração anterior e não pode ser recriada automaticamente.",
      }, { status: 409 });
    }

    const claim = await db.payment.updateMany({
      where: { id: payment.id, status: "PENDING", providerId: null },
      data: { provider: "LIVEPIX", providerId: LIVEPIX_PAYMENT_CREATING },
    });
    if (!claim.count) {
      const current = await db.payment.findUnique({ where: { id: payment.id } });
      if (current?.provider === "LIVEPIX" && current.pixPayload && current.qrCodeDataUrl) {
        return NextResponse.json({ paymentId: payment.id, reused: true });
      }
      return NextResponse.json({ error: "A cobrança mudou durante a operação. Atualize o painel e tente novamente." }, { status: 409 });
    }
    claimedPaymentId = payment.id;

    const charge = await createLivePixPayment({
      paymentId: payment.id,
      amountCents: payment.amountCents,
    });
    const saved = await db.payment.updateMany({
      where: {
        id: payment.id,
        status: "PENDING",
        provider: "LIVEPIX",
        providerId: LIVEPIX_PAYMENT_CREATING,
      },
      data: charge,
    });
    if (!saved.count) {
      console.error("LivePix checkout was created but could not be attached to its local reservation.", {
        operation: "persist_created_payment",
      });
      return NextResponse.json({
        error: "A cobrança foi criada, mas não foi possível confirmar a reserva. Entre em contato com o suporte antes de tentar novamente.",
      }, { status: 409 });
    }
    return NextResponse.json({ paymentId: payment.id });
  } catch (error) {
    if (error instanceof LivePixApiError) {
      if (error.status >= 400 && error.status < 500 && claimedPaymentId) {
        await db.payment.updateMany({
          where: {
            id: claimedPaymentId,
            status: "PENDING",
            provider: "LIVEPIX",
            providerId: LIVEPIX_PAYMENT_CREATING,
          },
          data: { providerId: null },
        });
        return NextResponse.json({
          error: "O LivePix recusou a solicitação. Confira a configuração da aplicação e tente novamente.",
        }, { status: 502 });
      }
      console.error("LivePix checkout retry could not be confirmed.", { operation: error.operation });
      return NextResponse.json({
        error: "Não foi possível confirmar se o LivePix recebeu a solicitação. Seus números continuam reservados para evitar uma cobrança duplicada; contate o suporte.",
      }, { status: 502 });
    }
    return errorResponse(error);
  }
}
