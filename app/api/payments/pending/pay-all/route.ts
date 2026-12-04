import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import {
  cancelStripePaymentIntent,
  createStripePaymentIntent,
  getStripeReadiness,
  getStripePaymentIntent,
  isStripeConfigured,
  isStripeCreationPending,
  STRIPE_PAYMENT_CREATING,
  StripePaymentError,
  stripePaymentMatches,
} from "@/lib/payments";
import { expirePendingReservations } from "@/lib/reservations";

type PendingEntry = {
  id: string;
  number: number;
  status: "PENDING" | "PAID";
  paymentId: string | null;
  raffle: { id: string; title: string; priceCents: number };
  paymentBatch: { id: string; userId: string | null; amountCents: number; status: string; provider: string | null; providerId: string | null } | null;
  payment: { id: string; userId: string | null; amountCents: number; status: string; provider: string | null; providerId: string | null; entryId: string | null } | null;
};

function linkedPayment(entry: PendingEntry) {
  return entry.paymentBatch ?? entry.payment;
}

async function getPendingEntries(userId: string, raffleId?: string) {
  return db.entry.findMany({
    where: { userId, status: "PENDING", ...(raffleId ? { raffleId } : {}) },
    include: { raffle: { select: { id: true, title: true, priceCents: true } }, paymentBatch: true, payment: true },
    orderBy: [{ createdAt: "asc" }, { number: "asc" }],
  }) as Promise<PendingEntry[]>;
}

function reusableStripePayment(entries: PendingEntry[], payments: NonNullable<ReturnType<typeof linkedPayment>>[], total: number) {
  return payments.length === 1 &&
    payments[0].status === "PENDING" &&
    payments[0].provider === "STRIPE" &&
    Boolean(payments[0].providerId && !isStripeCreationPending(payments[0].providerId)) &&
    payments[0].amountCents === total &&
    entries.every((entry) => linkedPayment(entry)?.id === payments[0].id);
}

function paymentCreationConflict(payments: NonNullable<ReturnType<typeof linkedPayment>>[]) {
  return payments.some((payment) => {
    if (payment.status !== "PENDING" || !payment.providerId) return false;
    return payment.provider !== "STRIPE" || isStripeCreationPending(payment.providerId);
  }) || payments.filter((payment) => payment.status === "PENDING" && payment.providerId).length > 1;
}

async function cancelExistingStripeIntents(
  userId: string,
  payments: NonNullable<ReturnType<typeof linkedPayment>>[],
) {
  for (const payment of payments) {
    if (payment.status !== "PENDING" || !payment.providerId) continue;
    if (payment.provider !== "STRIPE" || isStripeCreationPending(payment.providerId)) return false;
    try {
      let intent = await getStripePaymentIntent(payment.providerId);
      if (!stripePaymentMatches(intent, payment) || intent.status === "succeeded") return false;
      if (intent.status !== "canceled") intent = await cancelStripePaymentIntent(payment.providerId);
      if (intent.status !== "canceled" || !stripePaymentMatches(intent, payment)) return false;
      await db.$transaction(async (transaction) => {
        await transaction.payment.updateMany({
          where: { id: payment.id, provider: "STRIPE", providerId: intent.id, status: "PENDING" },
          data: { status: "FAILED", entryId: null },
        });
      });
    } catch {
      console.error("Existing Stripe payment could not be canceled before consolidation.", {
        operation: "consolidate_pending_payments",
      });
      return false;
    }
  }
  return true;
}

export async function POST(request: NextRequest) {
  let claimedPaymentId: string | null = null;
  try {
    const user = await requireUser();
    const body = await request.json().catch(() => ({})) as { raffleId?: unknown };
    const raffleId = typeof body.raffleId === "string" && body.raffleId.trim() ? body.raffleId : undefined;
    if (!raffleId) {
      return NextResponse.json({ error: "Informe o sorteio cujo pagamento será criado." }, { status: 400 });
    }
    await expirePendingReservations(new Date(), { userId: user.id, raffleId });
    if (!isStripeConfigured()) {
      const readiness = getStripeReadiness();
      return NextResponse.json({
        error: `Pagamento indisponível: configure ${readiness.missingEnvironmentVariables.join(" e ")} no servidor.`,
        code: "STRIPE_NOT_CONFIGURED",
        missingEnvironmentVariables: readiness.missingEnvironmentVariables,
      }, { status: 503 });
    }

    let pendingEntries = await getPendingEntries(user.id, raffleId);
    if (!pendingEntries.length) {
      return NextResponse.json({ error: "Você não tem números aguardando pagamento." }, { status: 409 });
    }
    const existingPayments = [...new Map(pendingEntries
      .map(linkedPayment)
      .filter((payment): payment is NonNullable<typeof payment> => Boolean(payment))
      .map((payment) => [payment.id, payment])).values()];
    const totalBeforeReconciliation = pendingEntries.reduce((sum, entry) => sum + entry.raffle.priceCents, 0);
    if (reusableStripePayment(pendingEntries, existingPayments, totalBeforeReconciliation)) {
      return NextResponse.json({ paymentId: existingPayments[0].id, reused: true });
    }
    if (!await cancelExistingStripeIntents(user.id, existingPayments)) {
      return NextResponse.json({
        error: "Uma cobrança ativa não pôde ser cancelada antes de consolidar os pagamentos. Nenhum novo pagamento foi criado; atualize o painel após a confirmação do webhook.",
      }, { status: 409 });
    }
    pendingEntries = await getPendingEntries(user.id, raffleId);
    if (!pendingEntries.length) {
      return NextResponse.json({ error: "Não há mais números aguardando pagamento." }, { status: 409 });
    }
    const initialTotal = pendingEntries.reduce((sum, entry) => sum + entry.raffle.priceCents, 0);
    if (initialTotal < 100) {
      return NextResponse.json({ error: "O total pendente precisa ser de pelo menos R$ 1,00 para gerar um checkout." }, { status: 400 });
    }
    const initialPayments = [...new Map(pendingEntries
      .map(linkedPayment)
      .filter((payment): payment is NonNullable<typeof payment> => Boolean(payment))
      .map((payment) => [payment.id, payment])).values()];

    if (reusableStripePayment(pendingEntries, initialPayments, initialTotal)) {
      return NextResponse.json({ paymentId: initialPayments[0].id, reused: true });
    }
    if (paymentCreationConflict(initialPayments)) {
      return NextResponse.json({
        error: "Há uma cobrança ativa ou em reconciliação. Atualize o painel; não será criada outra cobrança.",
      }, { status: 409 });
    }

    const reservation = await db.$transaction(async (transaction) => {
      const currentEntries = await transaction.entry.findMany({
        where: { userId: user.id, status: "PENDING", ...(raffleId ? { raffleId } : {}) },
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

      if (reusableStripePayment(currentEntries, currentPayments, currentTotal)) {
        return { paymentId: currentPayments[0].id, amountCents: currentTotal, reused: true };
      }
      if (paymentCreationConflict(currentPayments)) throw new Error("STRIPE_PAYMENT_ALREADY_ACTIVE");

      const entryIds = currentEntries.map((entry) => entry.id);
      const priorPaymentIds = currentPayments.map((payment) => payment.id);
      const payment = await transaction.payment.create({
        data: {
          amountCents: currentTotal,
          userId: user.id,
          raffleId: raffleId ?? currentEntries[0].raffle.id,
          provider: "STRIPE",
          providerId: STRIPE_PAYMENT_CREATING,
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

    const charge = await createStripePaymentIntent({
      paymentId: reservation.paymentId,
      userId: user.id,
      amountCents: reservation.amountCents,
    });
    const saved = await db.payment.updateMany({
      where: {
        id: reservation.paymentId,
        status: "PENDING",
        provider: "STRIPE",
        providerId: STRIPE_PAYMENT_CREATING,
      },
      data: { providerId: charge.providerId },
    });
    if (!saved.count) {
      console.error("Stripe PaymentIntent was created but could not be attached to its local reservation.", {
        operation: "persist_created_payment",
      });
      return NextResponse.json({
        error: "A cobrança foi criada, mas não foi possível confirmar a reserva. Atualize o checkout antes de tentar novamente.",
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
    if (error instanceof Error && error.message === "STRIPE_PAYMENT_ALREADY_ACTIVE") {
      return NextResponse.json({
        error: "Há uma cobrança ativa que não pode ser substituída com segurança. Cancele a cobrança atual ou contate o suporte.",
      }, { status: 409 });
    }
    if (error instanceof StripePaymentError) {
      if (error.statusCode !== null && error.statusCode >= 400 && error.statusCode < 500) {
        if (claimedPaymentId) {
          await db.payment.updateMany({
            where: {
              id: claimedPaymentId,
              status: "PENDING",
              provider: "STRIPE",
              providerId: STRIPE_PAYMENT_CREATING,
            },
            data: { providerId: null },
          });
        }
        return NextResponse.json({ error: "O Stripe recusou a solicitação. Confira a configuração da conta e tente novamente." }, { status: 502 });
      }
      return NextResponse.json({
        error: "Não foi possível confirmar se o Stripe recebeu a solicitação. Os números continuam reservados; tente abrir novamente a mesma cobrança.",
      }, { status: 502 });
    }
    return errorResponse(error);
  }
}
