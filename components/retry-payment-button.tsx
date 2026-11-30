"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LoadingOverlay } from "@/components/loading-overlay";

export function RetryPaymentButton({ paymentId }: { paymentId: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const router = useRouter();

  async function retry() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/payments/${paymentId}/retry`, { method: "POST" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Não foi possível gerar o Pix.");
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível gerar o Pix.");
    } finally {
      setBusy(false);
    }
  }

  return <>
    {busy && <LoadingOverlay label="Gerando o Pix..." />}
    {error && <p className="form-error" role="alert">{error}</p>}
    <button className="button button-primary button-wide" onClick={retry} disabled={busy}>Tentar gerar o Pix novamente</button>
  </>;
}
