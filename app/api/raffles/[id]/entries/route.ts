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
    if (!parsed.success) return NextResponse.json({ error: "Número inválido." }, { status: 400 });
    const raffle = await db.raffle.findUnique({ where: { id: raffleId } });
    if (!raffle || raffle.status !== "OPEN") return NextResponse.json({ error: "Este sorteio não está disponível." }, { status: 404 });
    if (parsed.data.number > raffle.entryLimit) return NextResponse.json({ error: "Número fora do intervalo do sorteio." }, { status: 400 });
    const profile = await db.user.findUnique({ where: { id: user.id }, select: { profileCompleted: true, instagramHandle: true, xHandle: true } });
    if (!profile?.profileCompleted || (!profile.instagramHandle && !profile.xHandle)) {
      return NextResponse.json({ error: "Complete seu perfil com Instagram ou X antes de participar." }, { status: 403 });
    }
    if (raffle.priceCents > 0 && !isAbacatePayConfigured()) {
      return NextResponse.json({ error: "Pagamento indisponível: AbacatePay não está configurado. Nenhum número foi reservado." }, { status: 503 });
    }

    const entry = await db.$transaction(async (transaction) => {
      const currentRaffle = await transaction.raffle.findUnique({ where: { id: raffleId } });
      if (!currentRaffle || currentRaffle.status !== "OPEN") throw new Error("Este sorteio não está disponível.");
      const created = await transaction.entry.create({
        data: { raffleId, userId: user.id, number: parsed.data.number, status: currentRaffle.priceCents === 0 ? "PAID" : "PENDING" },
      });
      if (currentRaffle.priceCents === 0) return { entry: created, paymentId: null, raffleTitle: currentRaffle.title };
      const payment = await transaction.payment.create({ data: { entryId: created.id, amountCents: currentRaffle.priceCents } });
      return { entry: created, paymentId: payment.id, raffleTitle: currentRaffle.title };
    });

    if (!entry.paymentId) return NextResponse.json({ entryId: entry.entry.id }, { status: 201 });
    try {
      const charge = await createAbacatePayCharge({ paymentId: entry.paymentId, amountCents: raffle.priceCents, description: `${raffle.title} - número ${parsed.data.number}` });
      await db.payment.update({ where: { id: entry.paymentId }, data: charge });
    } catch (error) {
      await db.$transaction(async (transaction) => {
        await transaction.entry.delete({ where: { id: entry.entry.id } });
      });
      if (error instanceof Error && error.message === "PAGAMENTO_INDISPONIVEL") {
        return NextResponse.json({ error: "Pagamento indisponível: configure o AbacatePay antes de participar." }, { status: 503 });
      }
      console.error("AbacatePay charge failed", error);
      return NextResponse.json({ error: "Não foi possível gerar o pagamento. Nenhum número foi reservado." }, { status: 502 });
    }
    return NextResponse.json({ entryId: entry.entry.id, paymentId: entry.paymentId }, { status: 201 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: "Este número já foi escolhido. Selecione outro." }, { status: 409 });
    }
    return errorResponse(error);
  }
}
