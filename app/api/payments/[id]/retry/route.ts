import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { createMercadoPagoPixOrder, getMercadoPagoReadiness, isMercadoPagoConfigured } from "@/lib/payments";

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
    await db.payment.update({ where: { id: payment.id }, data: charge });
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
    return errorResponse(error);
  }
}
