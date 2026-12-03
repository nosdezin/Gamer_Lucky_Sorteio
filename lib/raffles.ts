import { Prisma } from "@prisma/client";
import { randomInt } from "node:crypto";

export function chooseWinningNumber(limit: number, random: (max: number) => number = randomInt) {
  return random(limit) + 1;
}

export async function drawRaffle(
  transaction: Prisma.TransactionClient,
  raffleId: string,
  mode: "random" | "fixed",
  fixedNumber?: number,
) {
  const raffle = await transaction.raffle.findUnique({ where: { id: raffleId } });
  if (!raffle || raffle.status !== "OPEN") throw new Error("Sorteio não encontrado ou já finalizado.");
  const refundInProgress = await transaction.payment.findFirst({
    where: {
      status: "REFUND_PENDING",
      OR: [{ raffleId }, { entries: { some: { raffleId } } }],
    },
    select: { id: true },
  });
  if (refundInProgress) throw new Error("Aguarde a confirmação de um reembolso antes de finalizar este sorteio.");
  const number = mode === "random" ? chooseWinningNumber(raffle.entryLimit) : fixedNumber;
  if (!number || number < 1 || number > raffle.entryLimit) throw new Error("Número sorteado inválido.");
  const paidEntry = await transaction.entry.findFirst({
    where: { raffleId, number, status: "PAID" },
    select: { userId: true },
  });
  const finalized = await transaction.raffle.updateMany({
    where: { id: raffleId, status: "OPEN" },
    data: { status: "DRAWN", winnerNumber: number, winnerUserId: paidEntry?.userId ?? null, drawnAt: new Date() },
  });
  if (finalized.count !== 1) throw new Error("Sorteio não encontrado ou já finalizado.");
  return { number, winnerUserId: paidEntry?.userId ?? null };
}
