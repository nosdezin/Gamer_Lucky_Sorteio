import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import {
  createStripePaymentIntent,
  getStripeReadiness,
  isStripeConfigured,
  isStripeCreationRetryExpired,
  STRIPE_PAYMENT_CREATING,
  StripePaymentError,
} from "@/lib/payments";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let claimed = false;
  try {
    const user = await requireUser();
    if (!isStripeConfigured()) {
      const readiness = getStripeReadiness();
      return NextResponse.json({
        error: `Pagamento indisponível: configure ${readiness.missingEnvironmentVariables.join(" e ")} no servidor.`,
        code: "STRIPE_NOT_CONFIGURED",
        missingEnvironmentVariables: readiness.missingEnvironmentVariables,
      }, { status: 503 });
    }

    const payment = await db.payment.findUnique({
      where: { id },
      include: { entries: true, entry: true },
    });
    if (!payment || payment.status !== "PENDING") {
      return NextResponse.json({ error: "Esta cobrança não está disponível para nova tentativa." }, { status: 404 });
    }
    const entries = payment.entries.length ? payment.entries : payment.entry ? [payment.entry] : [];
    if (!entries.length || entries.some((entry) => entry.userId !== user.id) ||
        (payment.userId && payment.userId !== user.id)) {
      return NextResponse.json({ error: "Esta cobrança não pertence à sua conta." }, { status: 404 });
    }
    if (payment.provider === "STRIPE" && payment.providerId && payment.providerId !== STRIPE_PAYMENT_CREATING) {
      return NextResponse.json({ paymentId: payment.id, reused: true });
    }
    if (payment.providerId === STRIPE_PAYMENT_CREATING && isStripeCreationRetryExpired(payment.updatedAt)) {
      return NextResponse.json({
        error: "A tentativa idempotente passou da janela segura do Stripe. A cobrança precisa ser reconciliada manualmente antes de qualquer nova tentativa.",
      }, { status: 409 });
    }
    if (payment.providerId && payment.providerId !== STRIPE_PAYMENT_CREATING) {
      return NextResponse.json({
        error: "Esta cobrança pertence a um provedor anterior e não será recriada automaticamente.",
      }, { status: 409 });
    }

    if (!payment.providerId) {
      const claim = await db.payment.updateMany({
        where: { id: payment.id, status: "PENDING", providerId: null },
        data: { provider: "STRIPE", providerId: STRIPE_PAYMENT_CREATING, userId: user.id },
      });
      if (!claim.count) {
        const current = await db.payment.findUnique({ where: { id: payment.id } });
        if (current?.provider === "STRIPE" && current.providerId &&
            current.providerId !== STRIPE_PAYMENT_CREATING) {
          return NextResponse.json({ paymentId: payment.id, reused: true });
        }
        if (current?.provider !== "STRIPE" || current.providerId !== STRIPE_PAYMENT_CREATING) {
          return NextResponse.json({ error: "A cobrança mudou durante a operação. Atualize o painel." }, { status: 409 });
        }
      }
      claimed = true;
    } else {
      claimed = true;
    }

    const intent = await createStripePaymentIntent({
      paymentId: payment.id,
      userId: user.id,
      amountCents: payment.amountCents,
    });
    const saved = await db.payment.updateMany({
      where: {
        id: payment.id,
        status: "PENDING",
        provider: "STRIPE",
        providerId: STRIPE_PAYMENT_CREATING,
      },
      data: { providerId: intent.providerId, userId: user.id },
    });
    if (!saved.count) {
      console.error("Stripe PaymentIntent could not be attached to its local reservation.", {
        operation: "persist_created_payment",
      });
      return NextResponse.json({ error: "A cobrança foi criada; atualize o checkout para continuar." }, { status: 409 });
    }
    return NextResponse.json({ paymentId: payment.id });
  } catch (error) {
    if (error instanceof StripePaymentError && error.statusCode !== null &&
        error.statusCode >= 400 && error.statusCode < 500 && claimed) {
      await db.payment.updateMany({
        where: {
          id,
          status: "PENDING",
          provider: "STRIPE",
          providerId: STRIPE_PAYMENT_CREATING,
        },
        data: { providerId: null },
      });
      return NextResponse.json({
        error: "O Stripe recusou a solicitação. Confira a ativação dos meios de pagamento na conta.",
      }, { status: 502 });
    }
    if (error instanceof StripePaymentError) {
      return NextResponse.json({
        error: "Não foi possível confirmar a cobrança. Seus números continuam reservados; tente novamente neste mesmo checkout.",
      }, { status: 502 });
    }
    return errorResponse(error);
  }
}
