import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { db } from "@/lib/db";
import { createAbacatePayCharge, isAbacatePayConfigured } from "@/lib/payments";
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
      return NextResponse.json({ error: "O valor total precisa ser de pelo menos R$ 1,00 para gerar um Pix." }, { status: 400 });
    }
    if (raffle.priceCents > 0 && !isAbacatePayConfigured()) {
      return NextResponse.json({ error: "Pagamento indisponível: AbacatePay não está configurado. Nenhum número foi reservado." }, { status: 503 });
    }

    const reservation = await db.$transaction(async (transaction) => {
      const currentRaffle = await transaction.raffle.findUnique({ where: { id: raffleId } });
      if (!currentRaffle || currentRaffle.status !== "OPEN") throw new Error("Este sorteio não está disponível.");
      const currentTotal = currentRaffle.priceCents * numbers.length;
      if (currentRaffle.priceCents > 0 && currentTotal < 100) {
        throw new Error("O valor total precisa ser de pelo menos R$ 1,00 para gerar um Pix.");
      }
      const payment = currentRaffle.priceCents > 0
        ? await transaction.payment.create({ data: { amountCents: currentTotal } })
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
      const charge = await createAbacatePayCharge({
        paymentId,
        amountCents: reservation.amountCents,
        description: `${reservation.raffleTitle} - números ${numbers.join(", ")}`,
      });
      await db.payment.update({ where: { id: paymentId }, data: charge });
    } catch (error) {
      await db.$transaction(async (transaction) => {
        await transaction.entry.deleteMany({ where: { paymentId } });
        await transaction.payment.delete({ where: { id: paymentId } });
      });
      if (error instanceof Error && error.message === "PAGAMENTO_INDISPONIVEL") {
        return NextResponse.json({ error: "Pagamento indisponível: configure o AbacatePay antes de participar." }, { status: 503 });
      }
      console.error("AbacatePay charge failed", error);
      return NextResponse.json({ error: "Não foi possível gerar o pagamento. Nenhum número foi reservado." }, { status: 502 });
    }
    return NextResponse.json({ numbers, paymentId }, { status: 201 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: "Este número já foi escolhido. Selecione outro." }, { status: 409 });
    }
    if (error instanceof Error && error.message === "O valor total precisa ser de pelo menos R$ 1,00 para gerar um Pix.") {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return errorResponse(error);
  }
}
