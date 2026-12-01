import { Prisma } from "@prisma/client";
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

type PendingEntry = {
  id: string;
  number: number;
  status: "PENDING" | "PAID";
  paymentId: string | null;
  raffle: { id: string; title: string; priceCents: number };
  paymentBatch: { id: string; amountCents: number; status: string; provider: string | null; providerId: string | null; pixPayload: string | null; qrCodeDataUrl: string | null } | null;
  payment: { id: string; amountCents: number; status: string; provider: string | null; providerId: string | null; pixPayload: string | null; qrCodeDataUrl: string | null; entryId: string | null } | null;
};

function linkedPayment(entry: PendingEntry) {
  return entry.paymentBatch ?? entry.payment;
}

async function getPendingEntries(userId: string) {
  return db.entry.findMany({
    where: { userId, status: "PENDING" },
    include: { raffle: { select: { id: true, title: true, priceCents: true } }, paymentBatch: true, payment: true },
    orderBy: [{ createdAt: "asc" }, { number: "asc" }],
  }) as Promise<PendingEntry[]>;
}

function reusableLivePixPayment(entries: PendingEntry[], payments: NonNullable<ReturnType<typeof linkedPayment>>[], total: number) {
  return payments.length === 1 &&
    payments[0].status === "PENDING" &&
    payments[0].provider === "LIVEPIX" &&
    Boolean(payments[0].providerId && !isLivePixCreationPending(payments[0].providerId)) &&
    Boolean(payments[0].pixPayload && payments[0].qrCodeDataUrl) &&
    payments[0].amountCents === total &&
    entries.every((entry) => linkedPayment(entry)?.id === payments[0].id);
}

function paymentCreationConflict(payments: NonNullable<ReturnType<typeof linkedPayment>>[]) {
  return payments.some((payment) => {
    if (payment.status !== "PENDING" || !payment.providerId) return false;
    return payment.provider !== "LIVEPIX" || isLivePixCreationPending(payment.providerId) ||
      !payment.pixPayload || !payment.qrCodeDataUrl;
  }) || payments.filter((payment) => payment.status === "PENDING" && payment.providerId).length > 1;
}

export async function POST() {
  let claimedPaymentId: string | null = null;
  try {
    const user = await requireUser();
    if (!isLivePixConfigured()) {
      const readiness = getLivePixReadiness();
      return NextResponse.json({
        error: `Pagamento indisponível: configure ${readiness.missingEnvironmentVariables.join(" e ")} no servidor.`,
        code: "LIVEPIX_NOT_CONFIGURED",
        missingEnvironmentVariables: readiness.missingEnvironmentVariables,
      }, { status: 503 });
    }

    const initialEntries = await getPendingEntries(user.id);
    if (!initialEntries.length) {
      return NextResponse.json({ error: "Você não tem números aguardando pagamento." }, { status: 409 });
    }
    const initialTotal = initialEntries.reduce((sum, entry) => sum + entry.raffle.priceCents, 0);
    if (initialTotal < 100) {
      return NextResponse.json({ error: "O total pendente precisa ser de pelo menos R$ 1,00 para gerar um checkout." }, { status: 400 });
    }
    const initialPayments = [...new Map(initialEntries
      .map(linkedPayment)
      .filter((payment): payment is NonNullable<typeof payment> => Boolean(payment))
      .map((payment) => [payment.id, payment])).values()];

    if (reusableLivePixPayment(initialEntries, initialPayments, initialTotal)) {
      return NextResponse.json({ paymentId: initialPayments[0].id, reused: true });
    }
    if (paymentCreationConflict(initialPayments)) {
      return NextResponse.json({
        error: "Há uma solicitação de pagamento que não pode ser cancelada ou reconciliada automaticamente. Atualize o painel ou contate o suporte; não será criada outra cobrança.",
      }, { status: 409 });
    }

    const reservation = await db.$transaction(async (transaction) => {
      const currentEntries = await transaction.entry.findMany({
        where: { userId: user.id, status: "PENDING" },
        include: { raffle: { select: { id: true, title: true, priceCents: true } }, paymentBatch: true, payment: true },
        orderBy: [{ createdAt: "asc" }, { number: "asc" }],
      }) as PendingEntry[];
      if (!currentEntries.length) throw new Error("PENDING_PAYMENT_CHANGED");

      const currentTotal = currentEntries.reduce((sum, entry) => sum + entry.raffle.priceCents, 0);
      if (currentTotal < 100) throw new Error("PENDING_PAYMENT_BELOW_MINIMUM");
      const currentPayments = [...new Map(currentEntries
        .map(linkedPayment)
        .filter((payment): payment is NonNullable<typeof payment> => Boolean(payment))
        .map((payment) => [payment.id, payment])).values()];

      if (reusableLivePixPayment(currentEntries, currentPayments, currentTotal)) {
        return { paymentId: currentPayments[0].id, amountCents: currentTotal, reused: true };
      }
      if (paymentCreationConflict(currentPayments)) throw new Error("LIVEPIX_PAYMENT_NOT_CANCELLABLE");

      const entryIds = currentEntries.map((entry) => entry.id);
      const priorPaymentIds = currentPayments.map((payment) => payment.id);
      const payment = await transaction.payment.create({
        data: {
          amountCents: currentTotal,
          userId: user.id,
          provider: "LIVEPIX",
          providerId: LIVEPIX_PAYMENT_CREATING,
        },
      });
      const attached = await transaction.entry.updateMany({
        where: {
          id: { in: entryIds },
          userId: user.id,
          status: "PENDING",
          OR: [
            { paymentId: null },
            ...(priorPaymentIds.length ? [{ paymentId: { in: priorPaymentIds } }] : []),
          ],
        },
        data: { paymentId: payment.id },
      });
      if (attached.count !== entryIds.length) throw new Error("PENDING_PAYMENT_CHANGED");

      if (priorPaymentIds.length) {
        await transaction.payment.updateMany({
          where: { id: { in: priorPaymentIds }, status: "PENDING" },
          data: { status: "FAILED", entryId: null },
        });
      }
      return { paymentId: payment.id, amountCents: currentTotal, reused: false };
    });

    if (reservation.reused) return NextResponse.json({ paymentId: reservation.paymentId, reused: true });
    claimedPaymentId = reservation.paymentId;

    const charge = await createLivePixPayment({
      paymentId: reservation.paymentId,
      amountCents: reservation.amountCents,
    });
    const saved = await db.payment.updateMany({
      where: {
        id: reservation.paymentId,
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
    return NextResponse.json({ paymentId: reservation.paymentId });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: "Uma alteração concorrente ocorreu. Atualize o painel e tente novamente." }, { status: 409 });
    }
    if (error instanceof Error && error.message === "PENDING_PAYMENT_CHANGED") {
      return NextResponse.json({ error: "Seus pagamentos mudaram durante a operação. Atualize o painel e tente novamente." }, { status: 409 });
    }
    if (error instanceof Error && error.message === "PENDING_PAYMENT_BELOW_MINIMUM") {
      return NextResponse.json({ error: "O total pendente precisa ser de pelo menos R$ 1,00 para abrir o checkout." }, { status: 400 });
    }
    if (error instanceof Error && error.message === "LIVEPIX_PAYMENT_NOT_CANCELLABLE") {
      return NextResponse.json({
        error: "Há uma solicitação de pagamento que não pode ser cancelada pelo LivePix. Ela continua reservada e não será substituída por outra cobrança.",
      }, { status: 409 });
    }
    if (error instanceof LivePixApiError) {
      if (error.status >= 400 && error.status < 500) {
        if (claimedPaymentId) {
          await db.payment.updateMany({
            where: {
              id: claimedPaymentId,
              status: "PENDING",
              provider: "LIVEPIX",
              providerId: LIVEPIX_PAYMENT_CREATING,
            },
            data: { providerId: null },
          });
        }
        return NextResponse.json({ error: "O LivePix recusou a solicitação. Confira a configuração da aplicação e tente novamente." }, { status: 502 });
      }
      return NextResponse.json({
        error: "Não foi possível confirmar se o LivePix recebeu a solicitação. Os números continuam reservados para evitar uma cobrança duplicada; contate o suporte.",
      }, { status: 502 });
    }
    return errorResponse(error);
  }
}
