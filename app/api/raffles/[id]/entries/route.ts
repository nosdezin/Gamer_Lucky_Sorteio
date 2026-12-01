import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { db } from "@/lib/db";
import {
  createLivePixPayment,
  getLivePixReadiness,
  isLivePixConfigured,
  LIVEPIX_PAYMENT_CREATING,
  LivePixApiError,
} from "@/lib/payments";
import { entrySchema } from "@/lib/validation";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser();
    const { id: raffleId } = await params;
    const body: unknown = await request.json();
    const parsed = entrySchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: "Selecione ao menos um número válido." }, { status: 400 });
    const raffle = await db.raffle.findUnique({ where: { id: raffleId } });
    if (!raffle || raffle.status !== "OPEN") return NextResponse.json({ error: "Este sorteio não está disponível." }, { status: 404 });
    const numbers = [...parsed.data.numbers].sort((a, b) => a - b);
    if (numbers.some((number) => number > raffle.entryLimit)) return NextResponse.json({ error: "Número fora do intervalo do sorteio." }, { status: 400 });
    const profile = await db.user.findUnique({ where: { id: user.id }, select: { profileCompleted: true, instagramHandle: true, xHandle: true } });
    if (!profile?.profileCompleted || (!profile.instagramHandle && !profile.xHandle)) {
      return NextResponse.json({ error: "Complete seu perfil com Instagram ou X antes de participar." }, { status: 403 });
    }
    const requestedAmountCents = raffle.priceCents * numbers.length;
    if (raffle.priceCents > 0 && requestedAmountCents < 100) {
      return NextResponse.json({ error: "O valor total precisa ser de pelo menos R$ 1,00 para abrir o checkout." }, { status: 400 });
    }
    if (raffle.priceCents > 0 && !isLivePixConfigured()) {
      const readiness = getLivePixReadiness();
      console.error("LivePix is not ready for new payments.", {
        missingEnvironmentVariables: readiness.missingEnvironmentVariables,
      });
      return NextResponse.json({
        error: `Pagamento indisponível: configure ${readiness.missingEnvironmentVariables.join(" e ")} nas variáveis de ambiente da Vercel e faça um novo deploy. Nenhum número foi reservado.`,
        code: "LIVEPIX_NOT_CONFIGURED",
        missingEnvironmentVariables: readiness.missingEnvironmentVariables,
      }, { status: 503 });
    }

    const reservation = await db.$transaction(async (transaction) => {
      const currentRaffle = await transaction.raffle.findUnique({ where: { id: raffleId } });
      if (!currentRaffle || currentRaffle.status !== "OPEN") throw new Error("Este sorteio não está disponível.");
      const currentTotal = currentRaffle.priceCents * numbers.length;
      if (currentRaffle.priceCents > 0 && currentTotal < 100) {
        throw new Error("O valor total precisa ser de pelo menos R$ 1,00 para abrir o checkout.");
      }
      const payment = currentRaffle.priceCents > 0
        ? await transaction.payment.create({
          data: {
            amountCents: currentTotal,
            userId: user.id,
            provider: "LIVEPIX",
            providerId: LIVEPIX_PAYMENT_CREATING,
          },
        })
        : null;
      await transaction.entry.createMany({
        data: numbers.map((number) => ({
          raffleId,
          userId: user.id,
          number,
          paymentId: payment?.id ?? null,
          status: payment ? "PENDING" : "PAID",
        })),
      });
      return { paymentId: payment?.id ?? null, raffleTitle: currentRaffle.title, amountCents: currentTotal };
    });

    const paymentId = reservation.paymentId;
    if (!paymentId) return NextResponse.json({ numbers }, { status: 201 });
    try {
      const charge = await createLivePixPayment({
        paymentId,
        amountCents: reservation.amountCents,
      });
      const saved = await db.payment.updateMany({
        where: { id: paymentId, status: "PENDING", providerId: LIVEPIX_PAYMENT_CREATING },
        data: charge,
      });
      if (!saved.count) {
        console.error("LivePix checkout was created but could not be attached to its local reservation.", {
          operation: "persist_created_payment",
        });
        return NextResponse.json({ error: "A cobrança foi criada, mas não foi possível confirmar a reserva. Entre em contato com o suporte antes de tentar novamente." }, { status: 409 });
      }
    } catch (error) {
      if (error instanceof LivePixApiError && error.status >= 400 && error.status < 500) {
        await db.payment.updateMany({
          where: { id: paymentId, status: "PENDING", providerId: LIVEPIX_PAYMENT_CREATING },
          data: { providerId: null },
        });
        return NextResponse.json({ error: "O LivePix recusou a solicitação. Confira a configuração da aplicação e tente novamente.", paymentId }, { status: 502 });
      }
      console.error("LivePix checkout creation could not be confirmed.", {
        operation: "create_payment",
        ambiguousProviderResult: true,
      });
      return NextResponse.json({
        error: "Não foi possível confirmar se o LivePix recebeu a solicitação. Seus números continuam reservados para evitar uma cobrança duplicada; entre em contato com o suporte.",
        paymentId,
      }, { status: 502 });
    }
    return NextResponse.json({ numbers, paymentId }, { status: 201 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: "Este número já foi escolhido. Selecione outro." }, { status: 409 });
    }
    if (error instanceof Error && error.message === "O valor total precisa ser de pelo menos R$ 1,00 para abrir o checkout.") {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return errorResponse(error);
  }
}
