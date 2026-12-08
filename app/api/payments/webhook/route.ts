import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { verifySyncPayWebhook } from "@/lib/payments";

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : null;
}

function text(value: unknown) {
  return typeof value === "string" && value.length ? value : null;
}

function amountInCents(value: unknown) {
  const amount = typeof value === "number" || typeof value === "string" ? Number(value) : Number.NaN;
  return Number.isFinite(amount) && amount >= 0 ? Math.round(amount * 100) : null;
}

function entryIds(payment: {
  entries: { id: string }[];
  entry: { id: string } | null;
}) {
  return [...new Set([...payment.entries.map((entry) => entry.id), ...(payment.entry ? [payment.entry.id] : [])])];
}

export async function POST(request: NextRequest) {
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > 65_536) {
    return NextResponse.json({ error: "Notificação muito grande." }, { status: 413 });
  }
  const rawBody = await request.text();
  if (rawBody.length > 65_536) return NextResponse.json({ error: "Notificação muito grande." }, { status: 413 });

  let event: unknown;
  try {
    event = verifySyncPayWebhook(
      rawBody,
      request.headers.get("x-syncpay-signature"),
      request.headers.get("x-syncpay-event"),
    );
  } catch (error) {
    if (error instanceof Error && error.message === "SYNCPAY_WEBHOOK_NOT_CONFIGURED") {
      return NextResponse.json({ error: "Webhook SyncPay não configurado." }, { status: 503 });
    }
    console.warn("SyncPay webhook signature or payload validation failed.");
    return NextResponse.json({ error: "Assinatura ou payload da notificação inválido." }, { status: 400 });
  }

  const eventData = asRecord(event);
  const eventName = text(eventData?.event);
  const data = asRecord(eventData?.data);

  if (eventName === "transaction.updated") {
    const transaction = asRecord(eventData?.transaction) ?? asRecord(data?.transaction);
    const providerId = text(transaction?.reference_id);
    const status = text(transaction?.status);
    const amountCents = amountInCents(transaction?.amount);
    if (
      !providerId || !status || amountCents === null ||
      transaction?.currency !== "BRL" || transaction?.payment_method !== "pix"
    ) return NextResponse.json({ received: true });

    try {
      const payment = await db.payment.findFirst({
        where: { provider: "SYNCPAY", providerId },
        include: {
          entries: { select: { id: true, status: true } },
          entry: { select: { id: true, status: true } },
        },
      });
      if (!payment || payment.amountCents !== amountCents) {
        console.warn("SyncPay transaction did not match a local payment.", { operation: "match_transaction" });
        return NextResponse.json({ received: true });
      }

      const ids = entryIds(payment);
      if (status === "completed" && payment.status === "PENDING" && ids.length) {
        await db.$transaction(async (transactionClient) => {
          const changed = await transactionClient.payment.updateMany({
            where: { id: payment.id, provider: "SYNCPAY", providerId, status: "PENDING" },
            data: { status: "PAID" },
          });
          if (changed.count) {
            await transactionClient.entry.updateMany({
              where: { id: { in: ids }, status: "PENDING" },
              data: { status: "PAID" },
            });
          }
        });
      } else if (["failed", "refused", "three_ds_failed"].includes(status) && payment.status === "PENDING") {
        await db.$transaction(async (transactionClient) => {
          const changed = await transactionClient.payment.updateMany({
            where: { id: payment.id, provider: "SYNCPAY", providerId, status: "PENDING" },
            data: { status: "FAILED", entryId: null },
          });
          if (changed.count) {
            await transactionClient.entry.deleteMany({
              where: { id: { in: ids }, status: "PENDING" },
            });
          }
        });
      } else if (["chargeback", "med"].includes(status)) {
        await db.payment.updateMany({
          where: { id: payment.id, provider: "SYNCPAY", providerId, status: { in: ["PAID", "REFUND_PENDING"] } },
          data: { status: "DISPUTED" },
        });
      } else if (status === "refunding") {
        await db.payment.updateMany({
          where: { id: payment.id, provider: "SYNCPAY", providerId, status: "PAID" },
          data: { status: "REFUND_PENDING" },
        });
      } else if (status === "refunded") {
        await db.$transaction(async (transactionClient) => {
          const changed = await transactionClient.payment.updateMany({
            where: { id: payment.id, provider: "SYNCPAY", providerId, status: { in: ["PAID", "REFUND_PENDING"] } },
            data: { status: "REFUNDED" },
          });
          if (changed.count) {
            await transactionClient.entry.deleteMany({
              where: { id: { in: ids }, status: "PAID" },
            });
          }
        });
      }
      return NextResponse.json({ received: true });
    } catch {
      console.error("SyncPay transaction webhook reconciliation failed.", { operation: "reconcile_transaction" });
      return NextResponse.json({ error: "Falha temporária ao reconciliar o pagamento." }, { status: 500 });
    }
  }

  if (eventName?.startsWith("refund.")) {
    const refundData = asRecord(data?.refund) ?? data ?? asRecord(eventData?.refund) ?? eventData;
    const code = text(refundData?.code);
    const status = text(refundData?.status);
    const transactionData = asRecord(refundData?.transaction);
    const providerId = text(transactionData?.reference_id);
    if (!status || (!code && !providerId)) return NextResponse.json({ received: true });

    try {
      const payment = await db.payment.findFirst({
        where: {
          provider: "SYNCPAY",
          OR: [
            ...(code ? [{ providerRefundId: code }] : []),
            ...(providerId ? [{ providerId }] : []),
          ],
        },
        include: { entries: { select: { id: true, status: true } }, entry: { select: { id: true, status: true } } },
      });
      if (!payment) return NextResponse.json({ received: true });

      const ids = entryIds(payment);
      if (status === "completed") {
        await db.$transaction(async (transactionClient) => {
          const changed = await transactionClient.payment.updateMany({
            where: { id: payment.id, status: "REFUND_PENDING" },
            data: { status: "REFUNDED", ...(code ? { providerRefundId: code } : {}) },
          });
          if (changed.count) {
            await transactionClient.entry.deleteMany({
              where: { id: { in: ids }, status: "PAID" },
            });
          }
        });
      } else if (status === "rejected" || status === "cancelled") {
        await db.payment.updateMany({
          where: { id: payment.id, status: "REFUND_PENDING" },
          data: { status: "PAID", providerRefundId: null },
        });
      } else if (status === "requested" || status === "processing") {
        await db.payment.updateMany({
          where: { id: payment.id, status: "REFUND_PENDING" },
          data: code ? { providerRefundId: code } : {},
        });
      }
      return NextResponse.json({ received: true });
    } catch {
      console.error("SyncPay refund webhook reconciliation failed.", { operation: "reconcile_refund" });
      return NextResponse.json({ error: "Falha temporária ao reconciliar o reembolso." }, { status: 500 });
    }
  }

  return NextResponse.json({ received: true });
}
