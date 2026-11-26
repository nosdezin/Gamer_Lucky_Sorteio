"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function RaffleEntry({ raffleId, entryLimit, priceCents, reservedNumbers }: { raffleId: string; entryLimit: number; priceCents: number; reservedNumbers: number[] }) {
  const [number, setNumber] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const price = priceCents === 0 ? "Grátis" : (priceCents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

  async function join() {
    if (!number) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/raffles/${raffleId}/entries`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ number }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      if (result.paymentId) router.push(`/payment/${result.paymentId}`);
      else router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível participar.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="entry-panel">
      <div className="entry-heading"><div><p className="eyebrow">ESCOLHA SEU NÚMERO</p><h2>Qual vai ser o seu?</h2></div><span className="price-chip">{price}</span></div>
      <div className="number-grid" aria-label="Números disponíveis">
        {Array.from({ length: entryLimit }, (_, index) => index + 1).map((value) => (
          <button key={value} type="button" disabled={reservedNumbers.includes(value)} aria-label={reservedNumbers.includes(value) ? `Número ${value} indisponível` : `Escolher número ${value}`} className={`number-cell ${number === value ? "selected" : ""}`} onClick={() => setNumber(value)}>{String(value).padStart(2, "0")}</button>
        ))}
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="button button-primary button-wide" disabled={!number || busy} onClick={join}>{busy ? "Processando..." : `Participar${number ? ` com o nº ${String(number).padStart(2, "0")}` : ""}`}</button>
      <p className="subtle-text">O número só é confirmado após a aprovação do pagamento, quando aplicável.</p>
    </section>
  );
}
