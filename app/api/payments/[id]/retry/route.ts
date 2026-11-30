import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import {
  cancelMercadoPagoOrder,
  createMercadoPagoPixOrder,
  getMercadoPagoReadiness,
  isMercadoPagoConfigured,
} from "@/lib/payments";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser();
    const { id } = await params;
    if (!isMercadoPagoConfigured()) {
      const readiness = getMercadoPagoReadiness();
      return NextResponse.json({
        error: `Pagamento indisponível: configure ${readiness.missingEnvironmentVariables.join(" e ")} nas variáveis de ambiente da Vercel e faça um novo deploy.`,
        code: "MERCADO_PAGO_NOT_CONFIGURED",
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
    if (payment.providerId && payment.pixPayload && payment.qrCodeDataUrl) {
      return NextResponse.json({ paymentId: payment.id });
    }

    const raffleNames = [...new Set(entries.map((entry) => entry.raffle.title))];
    const description = `${raffleNames.join(", ")} - números ${entries.map((entry) => entry.number).sort((a, b) => a - b).join(", ")}`;
    const charge = await createMercadoPagoPixOrder({
      paymentId: payment.id,
      amountCents: payment.amountCents,
      description,
      payerEmail: user.email,
    });
    const saved = await db.payment.updateMany({
      where: { id: payment.id, status: "PENDING" },
      data: charge,
    });
    if (!saved.count) {
      try {
        await cancelMercadoPagoOrder(charge.providerId);
      } catch {
        console.error("Could not cancel an Order created for an already-cancelled local payment.", {
          operation: "cancel_orphaned_order",
        });
      }
      return NextResponse.json({ error: "A cobrança foi cancelada durante a geração do Pix." }, { status: 409 });
    }
    return NextResponse.json({ paymentId: payment.id });
  } catch (error) {
    console.error("Mercado Pago order retry failed.", {
      error: error instanceof Error ? error.message : "unknown",
    });
    if (error instanceof Error && error.message === "PAGAMENTO_INDISPONIVEL") {
      const readiness = getMercadoPagoReadiness();
      return NextResponse.json({
        error: `Pagamento indisponível: configure ${readiness.missingEnvironmentVariables.join(" e ")} nas variáveis de ambiente da Vercel e faça um novo deploy.`,
        code: "MERCADO_PAGO_NOT_CONFIGURED",
        missingEnvironmentVariables: readiness.missingEnvironmentVariables,
      }, { status: 503 });
    }
    if (error instanceof Error && error.message.startsWith("MERCADO_PAGO_PROVIDER_ERROR_")) {
      return NextResponse.json({
        error: "O Mercado Pago recusou a solicitação de cobrança. Confira o access token e o ambiente configurado.",
      }, { status: 502 });
    }
    return errorResponse(error);
  }
}
