import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { db } from "@/lib/db";
import {
  createStripePaymentIntent,
  getStripeReadiness,
  isStripeConfigured,
  STRIPE_PAYMENT_CREATING,
  StripePaymentError,
} from "@/lib/payments";
import { entrySchema } from "@/lib/validation";
import { expirePendingReservations } from "@/lib/reservations";

const MAX_ENTRIES_PER_USER_PER_RAFFLE = 35;
const ENTRY_PAYMENT_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser();
    const { id: raffleId } = await params;
    await expirePendingReservations(new Date(), { userId: user.id, raffleId });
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
    if (raffle.priceCents > 0 && !isStripeConfigured()) {
      const readiness = getStripeReadiness();
      console.error("Stripe is not ready for new payments.", {
        missingEnvironmentVariables: readiness.missingEnvironmentVariables,
      });
      return NextResponse.json({
        error: `Pagamento indisponível: configure ${readiness.missingEnvironmentVariables.join(" e ")} nas variáveis de ambiente da Vercel e faça um novo deploy. Nenhum número foi reservado.`,
        code: "STRIPE_NOT_CONFIGURED",
        missingEnvironmentVariables: readiness.missingEnvironmentVariables,
      }, { status: 503 });
    }

    const reservation = await db.$transaction(async (transaction) => {
      const currentRaffle = await transaction.raffle.findUnique({ where: { id: raffleId } });
      if (!currentRaffle || currentRaffle.status !== "OPEN") throw new Error("Este sorteio não está disponível.");
      const reservedCount = await transaction.entry.count({ where: { raffleId, userId: user.id } });
      if (reservedCount + numbers.length > MAX_ENTRIES_PER_USER_PER_RAFFLE) {
        throw new Error("Você pode ter no máximo 35 números por sorteio, incluindo os que aguardam pagamento.");
      }
      const now = new Date();
      const expiresAt = new Date(Math.min(
        now.getTime() + ENTRY_PAYMENT_WINDOW_MS,
        currentRaffle.endsAt?.getTime() ?? Number.POSITIVE_INFINITY,
      ));
      if (expiresAt <= now) throw new Error("O prazo deste sorteio terminou. Não é possível reservar números.");
      const currentTotal = currentRaffle.priceCents * numbers.length;
      if (currentRaffle.priceCents > 0 && currentTotal < 100) {
        throw new Error("O valor total precisa ser de pelo menos R$ 1,00 para abrir o checkout.");
      }
      const payment = currentRaffle.priceCents > 0
        ? await transaction.payment.create({
          data: {
            amountCents: currentTotal,
            userId: user.id,
            raffleId,
            provider: "STRIPE",
            providerId: STRIPE_PAYMENT_CREATING,
          },
        })
        : null;
      await transaction.entry.createMany({
        data: numbers.map((number) => ({
          raffleId,
          userId: user.id,
          number,
          expiresAt,
          paymentId: payment?.id ?? null,
          status: payment ? "PENDING" : "PAID",
        })),
      });
      return { paymentId: payment?.id ?? null, raffleTitle: currentRaffle.title, amountCents: currentTotal };
    });

    const paymentId = reservation.paymentId;
    if (!paymentId) return NextResponse.json({ numbers }, { status: 201 });
    try {
      const charge = await createStripePaymentIntent({
        paymentId,
        userId: user.id,
        amountCents: reservation.amountCents,
      });
      const saved = await db.payment.updateMany({
        where: { id: paymentId, status: "PENDING", provider: "STRIPE", providerId: STRIPE_PAYMENT_CREATING },
        data: { providerId: charge.providerId },
      });
      if (!saved.count) {
        console.error("Stripe PaymentIntent was created but could not be attached to its local reservation.", {
          operation: "persist_created_payment",
        });
        return NextResponse.json({ error: "A cobrança foi criada, mas não foi possível confirmar a reserva. Atualize o checkout antes de tentar novamente." }, { status: 409 });
      }
    } catch (error) {
      if (error instanceof StripePaymentError && error.statusCode !== null &&
          error.statusCode >= 400 && error.statusCode < 500) {
        await db.payment.updateMany({
          where: { id: paymentId, status: "PENDING", provider: "STRIPE", providerId: STRIPE_PAYMENT_CREATING },
          data: { providerId: null },
        });
        return NextResponse.json({ error: "O Stripe recusou a solicitação. Confira se a conta está habilitada para cartão e Pix e tente novamente.", paymentId }, { status: 502 });
      }
      console.error("Stripe PaymentIntent creation could not be confirmed.", {
        operation: "create_payment",
        ambiguousProviderResult: true,
      });
      return NextResponse.json({
        error: "Não foi possível confirmar se o Stripe recebeu a solicitação. Seus números continuam reservados; tente abrir novamente o mesmo checkout antes de fazer outra solicitação.",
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
    if (error instanceof Error && error.message.includes("no máximo 35 números")) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    if (error instanceof Error && error.message.includes("prazo deste sorteio")) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return NextResponse.json({ error: "Outra reserva ocorreu ao mesmo tempo. Atualize os números e tente novamente." }, { status: 409 });
    }
    return errorResponse(error);
  }
}
