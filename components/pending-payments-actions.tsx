"use client";

import { useEffect, useRef, useState } from "react";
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
  const [confirming, setConfirming] = useState(false);
  const dialogRef = useRef<HTMLElement>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const router = useRouter();
  const total = (totalCents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

  useEffect(() => {
    if (!confirming) {
      restoreFocusRef.current?.focus();
      restoreFocusRef.current = null;
      return;
    }
    const dialog = dialogRef.current;
    const focusable = () => [...(dialog?.querySelectorAll<HTMLElement>("button:not(:disabled)") ?? [])];
    focusable()[0]?.focus();
    function trapFocus(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        if (!busy) setConfirming(false);
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusable();
      if (!items.length) {
        event.preventDefault();
        dialog?.focus();
      } else if (event.shiftKey && document.activeElement === items[0]) {
        event.preventDefault();
        items.at(-1)?.focus();
      } else if (!event.shiftKey && document.activeElement === items.at(-1)) {
        event.preventDefault();
        items[0].focus();
      }
    }
    document.addEventListener("keydown", trapFocus);
    return () => document.removeEventListener("keydown", trapFocus);
  }, [busy, confirming]);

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
    if (busy) return;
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
      <p>Você pode pagar todos os números em um único Pix SyncPay{canCancel ? " ou cancelar as reservas ainda não enviadas." : "."}</p>
      {paymentDeadline && <p className="reservation-deadline">Pague até <strong>{formatBrasiliaDateTime(new Date(paymentDeadline))} (horário de Brasília)</strong> para manter esses números reservados.</p>}
    </div>
    <div className="pending-payments-total"><span>Total a pagar</span><strong>{total}</strong></div>
    <div className="pending-payments-controls">
      <button className="button button-primary" disabled={busy || totalCents < 100} onClick={payAll}>
        {busy ? "Processando..." : "Pagar tudo pendente"}
      </button>
      {canCancel && <button
        ref={cancelButtonRef}
        className="button button-outline"
        disabled={busy}
        onClick={() => {
          if (document.activeElement instanceof HTMLElement) restoreFocusRef.current = document.activeElement;
          setConfirming(true);
        }}
      >Cancelar reservas</button>}
    </div>
    {!canCancel && <p className="auth-muted">Há um Pix ativo ou em reconciliação. A SyncPay não permite cancelar uma cobrança Pix pelo site; os números ficam reservados até a confirmação do pagamento ou da falha.</p>}
    {totalCents < 100 && <p className="form-error">O total precisa ser de pelo menos R$ 1,00 para abrir o checkout.</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {notice && <p className="success-message" role="status">{notice}</p>}
    {confirming && <div className="confirm-dialog-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !busy) setConfirming(false);
    }}>
      <section
        ref={dialogRef}
        className="confirm-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={`cancel-pending-${raffleId}-title`}
        aria-describedby={`cancel-pending-${raffleId}-description`}
        tabIndex={-1}
      >
        <span className="confirm-dialog-icon" aria-hidden="true">!</span>
        <p className="eyebrow">CANCELAR RESERVAS</p>
        <h2 id={`cancel-pending-${raffleId}-title`}>Liberar estes números?</h2>
        <p id={`cancel-pending-${raffleId}-description`}>
          Serão canceladas as solicitações de pagamento de {entryCount} {entryCount === 1 ? "número" : "números"}. Um Pix ativo não pode ser cancelado pelo site e manterá os números reservados até a confirmação do status.
        </p>
        <div className="confirm-dialog-actions">
          <button type="button" className="button button-outline" disabled={busy} onClick={() => setConfirming(false)}>Não, manter</button>
          <button type="button" className="button button-danger" disabled={busy} onClick={() => {
            setConfirming(false);
            void cancelAll();
          }}>{busy ? "Cancelando..." : "Sim, cancelar"}</button>
        </div>
      </section>
    </div>}
  </section>;
}

