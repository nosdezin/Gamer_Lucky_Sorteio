"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LoadingOverlay } from "@/components/loading-overlay";
import { formatBrasiliaDateTime } from "@/lib/reservation-schedule";

export function PendingPaymentsActions({
  raffleId,
  entryCount,
  totalCents,
  canCancel,
  paymentDeadline,
}: {
  raffleId: string;
  entryCount: number;
  totalCents: number;
  canCancel: boolean;
  paymentDeadline: string | null;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const router = useRouter();
  const total = (totalCents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

  async function payAll() {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/payments/pending/pay-all", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ raffleId }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Não foi possível gerar o pagamento.");
      router.push(`/payment/${result.paymentId}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível gerar o pagamento.");
    } finally {
      setBusy(false);
    }
  }

  async function cancelAll() {
    if (busy || !window.confirm(`Cancelar as solicitações de pagamento de ${entryCount} números? Cobranças Stripe serão canceladas antes de liberar os números; cobranças de integrações antigas não serão alteradas.`)) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/payments/pending/cancel-all", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ raffleId }),
      });
      const result = await response.json();
      const notices: string[] = [];
      if (result.cancelledEntries > 0) {
        notices.push(`${result.cancelledEntries} ${result.cancelledEntries === 1 ? "número foi liberado" : "números foram liberados"}.`);
      }
      if (result.confirmedEntries > 0) notices.push("Uma cobrança já estava paga; seus números foram atualizados.");
      if (notices.length) {
        setNotice(notices.join(" "));
        router.refresh();
      }
      if (!response.ok) throw new Error(result.error ?? "Não foi possível cancelar todas as solicitações.");
      if (!notices.length) setNotice("Não havia solicitações que pudessem ser canceladas.");
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível cancelar as solicitações.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="pending-payments-panel" aria-label="Pagamentos pendentes">
    {busy && <LoadingOverlay label="Atualizando seus pagamentos..." />}
    <div>
      <p className="eyebrow">PAGAMENTO PENDENTE</p>
      <h2>{entryCount} {entryCount === 1 ? "número aguardando" : "números aguardando"}</h2>
      <p>Você pode pagar todos os números em um único checkout Stripe{canCancel ? " ou cancelar as reservas ainda não enviadas." : "."}</p>
      {paymentDeadline && <p className="reservation-deadline">Pague até <strong>{formatBrasiliaDateTime(new Date(paymentDeadline))} (horário de Brasília)</strong> para manter esses números reservados.</p>}
    </div>
    <div className="pending-payments-total"><span>Total a pagar</span><strong>{total}</strong></div>
    <div className="pending-payments-controls">
      <button className="button button-primary" disabled={busy || totalCents < 100} onClick={payAll}>
        {busy ? "Processando..." : "Pagar tudo pendente"}
      </button>
      {canCancel && <button className="button button-outline" disabled={busy} onClick={cancelAll}>Cancelar reservas sem checkout</button>}
    </div>
    {!canCancel && <p className="auth-muted">Há uma cobrança ativa ou em reconciliação. Cancele a cobrança Stripe antes de liberar os números; cobranças de integrações antigas exigem revisão manual.</p>}
    {totalCents < 100 && <p className="form-error">O total precisa ser de pelo menos R$ 1,00 para abrir o checkout.</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {notice && <p className="success-message" role="status">{notice}</p>}
  </section>;
}
