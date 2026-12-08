"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

export function RefundPaymentButton({
  paymentId,
  entryCount,
}: {
  paymentId: string;
  entryCount: number;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const dialogRef = useRef<HTMLElement>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const router = useRouter();

  useEffect(() => {
    if (!confirming) {
      restoreFocusRef.current?.focus();
      restoreFocusRef.current = null;
      return;
    }
    const dialog = dialogRef.current;
    if (!restoreFocusRef.current && document.activeElement instanceof HTMLElement) {
      restoreFocusRef.current = document.activeElement;
    }
    const focusable = () => [...(dialog?.querySelectorAll<HTMLElement>("button:not(:disabled)") ?? [])];
    (busy ? dialog : focusable()[0])?.focus();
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
        return;
      }
      if (event.shiftKey && document.activeElement === items[0]) {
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

  async function refund() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/payments/refund", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paymentId }),
      });
      const result = await response.json();
      if (!response.ok && response.status !== 202) throw new Error(result.error ?? "Não foi possível solicitar o reembolso.");
      setConfirming(false);
      setMessage(result.status === "REFUNDED"
        ? "Reembolso confirmado pela SyncPay. Seus números foram liberados."
        : "Solicitação enviada à SyncPay. O reembolso depende de aprovação; seus números permanecem protegidos até a confirmação.");
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível solicitar o reembolso.");
    } finally {
      setBusy(false);
    }
  }

  return <>
    <button className="button button-outline refund-button" type="button" onClick={() => setConfirming(true)}>
      Reembolsar lote ({entryCount} {entryCount === 1 ? "número" : "números"})
    </button>
    {message && <p className="success-message" role="status">{message}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {confirming && <div className="confirm-dialog-backdrop">
      <section ref={dialogRef} className="confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby={`refund-${paymentId}-title`} aria-describedby={`refund-${paymentId}-description`} tabIndex={-1}>
        <span className="confirm-dialog-icon" aria-hidden="true">↩</span>
        <p className="eyebrow">REEMBOLSO DO LOTE</p>
        <h2 id={`refund-${paymentId}-title`}>Reembolsar todos os números?</h2>
        <p id={`refund-${paymentId}-description`}>A solicitação reembolsa a cobrança Pix inteira ({entryCount} {entryCount === 1 ? "número" : "números"}) e depende da aprovação da SyncPay. Uma taxa de R$ 1,00 será retida do saldo da plataforma. Seus números só serão liberados após a confirmação do reembolso.</p>
        <div className="confirm-dialog-actions">
          <button type="button" className="button button-outline" disabled={busy} onClick={() => setConfirming(false)}>Manter números</button>
          <button type="button" className="button button-danger" disabled={busy} onClick={() => void refund()}>{busy ? "Solicitando..." : "Confirmar reembolso"}</button>
        </div>
      </section>
    </div>}
  </>;
}
