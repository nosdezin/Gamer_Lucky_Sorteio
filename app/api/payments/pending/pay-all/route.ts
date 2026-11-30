import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import {
  cancelMercadoPagoOrder,
  createMercadoPagoPixOrder,
  getMercadoPagoReadiness,
  isMercadoPagoConfigured,
  isMercadoPagoOrderPaid,
} from "@/lib/payments";

type PendingEntry = {
  id: string;
  number: number;
  status: "PENDING" | "PAID";
  paymentId: string | null;
  raffle: { id: string; title: string; priceCents: number };
  paymentBatch: { id: string; amountCents: number; status: string; providerId: string | null; pixPayload: string | null; qrCodeDataUrl: string | null } | null;
  payment: { id: string; amountCents: number; status: string; providerId: string | null; pixPayload: string | null; qrCodeDataUrl: string | null; entryId: string | null } | null;
};

function linkedPayment(entry: PendingEntry) {
  return entry.paymentBatch ?? entry.payment;
}

function orderTotalMatches(orderTotal: string | undefined, amountCents: number) {
  return orderTotal === (amountCents / 100).toFixed(2);
}

async function getPendingEntries(userId: string) {
  return db.entry.findMany({
    where: { userId, status: "PENDING" },
    include: { raffle: { select: { id: true, title: true, priceCents: true } }, paymentBatch: true, payment: true },
    orderBy: [{ createdAt: "asc" }, { number: "asc" }],
  }) as Promise<PendingEntry[]>;
}

async function confirmPaidOrder(paymentId: string, order: Awaited<ReturnType<typeof cancelMercadoPagoOrder>>) {
  const payment = await db.payment.findUnique({
    where: { id: paymentId },
    include: { entries: true, entry: true },
  });
  if (!payment || payment.status !== "PENDING" || payment.providerId !== order.id ||
      order.external_reference !== payment.id || !orderTotalMatches(order.total_amount, payment.amountCents) ||
      !isMercadoPagoOrderPaid(order, payment.amountCents)) {
    return false;
  }
  await db.$transaction(async (transaction) => {
    const updated = await transaction.payment.updateMany({
      where: { id: payment.id, status: "PENDING" },
      data: { status: "PAID" },
    });
    if (!updated.count) return;
    await transaction.entry.updateMany({
      where: { paymentId: payment.id, status: "PENDING" },
      data: { status: "PAID" },
    });
    if (payment.entryId) {
      await transaction.entry.updateMany({
        where: { id: payment.entryId, status: "PENDING" },
        data: { status: "PAID" },
      });
    }
  });
  return true;
}

export async function POST() {
  try {
    const user = await requireUser();
    if (!isMercadoPagoConfigured()) {
      const readiness = getMercadoPagoReadiness();
      return NextResponse.json({
        error: `Pagamento indisponível: configure ${readiness.missingEnvironmentVariables.join(" e ")} no servidor.`,
        code: "MERCADO_PAGO_NOT_CONFIGURED",
        missingEnvironmentVariables: readiness.missingEnvironmentVariables,
      }, { status: 503 });
    }

    const initialEntries = await getPendingEntries(user.id);
    if (!initialEntries.length) {
      return NextResponse.json({ error: "Você não tem números aguardando pagamento." }, { status: 409 });
    }
    const initialTotal = initialEntries.reduce((sum, entry) => sum + entry.raffle.priceCents, 0);
    if (initialTotal < 100) {
      return NextResponse.json({ error: "O total pendente precisa ser de pelo menos R$ 1,00 para gerar um Pix." }, { status: 400 });
    }

    const initialPayments = [...new Map(initialEntries
      .map(linkedPayment)
      .filter((payment): payment is NonNullable<typeof payment> => Boolean(payment))
      .map((payment) => [payment.id, payment])).values()];

    if (initialPayments.length === 1 && initialPayments[0].status === "PENDING" &&
        initialEntries.every((entry) => linkedPayment(entry)?.id === initialPayments[0].id) &&
        initialPayments[0].amountCents === initialTotal &&
        initialPayments[0].providerId && initialPayments[0].pixPayload && initialPayments[0].qrCodeDataUrl) {
      return NextResponse.json({ paymentId: initialPayments[0].id, reused: true });
    }

    const cancelledPaymentIds: string[] = [];
    for (const payment of initialPayments) {
      if (payment.status !== "PENDING" || !payment.providerId) continue;
      try {
        const order = await cancelMercadoPagoOrder(payment.providerId);
        if (order.external_reference !== payment.id || order.id !== payment.providerId) {
          return NextResponse.json({ error: "Não foi possível reconciliar uma cobrança pendente. Atualize o painel e tente novamente." }, { status: 409 });
        }
        if (["canceled", "cancelled"].includes(order.status ?? "")) {
          cancelledPaymentIds.push(payment.id);
          continue;
        }
        if (orderTotalMatches(order.total_amount, payment.amountCents) && isMercadoPagoOrderPaid(order, payment.amountCents)) {
          await confirmPaidOrder(payment.id, order);
          return NextResponse.json({ error: "Uma das cobranças já foi paga. O painel foi atualizado; confira seus números confirmados." }, { status: 409 });
        }
        console.warn("Mercado Pago order could not be consolidated.", {
          operation: "cancel_before_consolidation",
          paymentId: payment.id,
          providerStatus: order.status ?? "unknown",
        });
        return NextResponse.json({ error: "Uma cobrança existente não pode ser cancelada agora. Atualize o painel e tente novamente." }, { status: 409 });
      } catch (error) {
        console.error("Could not cancel an existing Order before consolidating pending payments.", {
          operation: "cancel_before_consolidation",
          paymentId: payment.id,
          errorType: error instanceof Error && error.name === "AbortError" ? "timeout" : "request_failed",
        });
        return NextResponse.json({ error: "Não foi possível cancelar uma cobrança antiga para consolidar os pagamentos. Nenhum novo Pix foi criado." }, { status: 502 });
      }
    }

    const reservation = await db.$transaction(async (transaction) => {
      const currentEntries = await transaction.entry.findMany({
        where: { userId: user.id, status: "PENDING" },
        include: { raffle: { select: { id: true, title: true, priceCents: true } }, paymentBatch: true, payment: true },
        orderBy: [{ createdAt: "asc" }, { number: "asc" }],
      }) as PendingEntry[];
      if (!currentEntries.length) throw new Error("PENDING_PAYMENT_CHANGED");

      const currentTotal = currentEntries.reduce((sum, entry) => sum + entry.raffle.priceCents, 0);
      const currentPayments = [...new Map(currentEntries
        .map(linkedPayment)
        .filter((payment): payment is NonNullable<typeof payment> => Boolean(payment))
        .map((payment) => [payment.id, payment])).values()];

      if (currentPayments.length === 1 && currentPayments[0].status === "PENDING" &&
          currentEntries.every((entry) => linkedPayment(entry)?.id === currentPayments[0].id) &&
          currentPayments[0].amountCents === currentTotal) {
        return { paymentId: currentPayments[0].id, amountCents: currentTotal, entries: currentEntries, reused: true };
      }

      const hasUncancelledProviderOrder = currentPayments.some((payment) =>
        payment.status === "PENDING" && payment.providerId && !cancelledPaymentIds.includes(payment.id),
      );
      if (hasUncancelledProviderOrder) throw new Error("PENDING_PAYMENT_CHANGED");

      const entryIds = currentEntries.map((entry) => entry.id);
      const priorPaymentIds = currentPayments.map((payment) => payment.id);
      const payment = await transaction.payment.create({ data: { amountCents: currentTotal, userId: user.id } });
      const attachableEntries = await transaction.entry.updateMany({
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
      if (attachableEntries.count !== entryIds.length) throw new Error("PENDING_PAYMENT_CHANGED");

      if (priorPaymentIds.length) {
        await transaction.payment.updateMany({
          where: { id: { in: priorPaymentIds }, status: "PENDING" },
          data: { status: "FAILED", entryId: null },
        });
      }
      return { paymentId: payment.id, amountCents: currentTotal, entries: currentEntries, reused: false };
    });

    if (reservation.reused) {
      const payment = await db.payment.findUnique({ where: { id: reservation.paymentId } });
      if (payment?.providerId && payment.pixPayload && payment.qrCodeDataUrl) {
        return NextResponse.json({ paymentId: reservation.paymentId, reused: true });
      }
    }

    const titles = [...new Set(reservation.entries.map((entry) => entry.raffle.title))];
    const numbers = reservation.entries.map((entry) => `#${entry.number}`).join(", ");
    const charge = await createMercadoPagoPixOrder({
      paymentId: reservation.paymentId,
      amountCents: reservation.amountCents,
      description: `${titles.join(", ")} - números ${numbers}`,
      payerEmail: user.email,
    });
    const saved = await db.payment.updateMany({
      where: { id: reservation.paymentId, status: "PENDING" },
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
      return NextResponse.json({ error: "A cobrança foi cancelada enquanto o Pix estava sendo criado." }, { status: 409 });
    }
    return NextResponse.json({ paymentId: reservation.paymentId });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: "Uma alteração concorrente ocorreu. Atualize o painel e tente novamente." }, { status: 409 });
    }
    if (error instanceof Error && error.message === "PENDING_PAYMENT_CHANGED") {
      return NextResponse.json({ error: "Seus pagamentos mudaram durante a operação. Atualize o painel e tente novamente." }, { status: 409 });
    }
    if (error instanceof Error && error.message.startsWith("MERCADO_PAGO_PROVIDER_ERROR_")) {
      return NextResponse.json({
        error: "O Mercado Pago recusou a solicitação de cobrança. Confira a configuração do access token e tente novamente.",
      }, { status: 502 });
    }
    return errorResponse(error);
  }
}
