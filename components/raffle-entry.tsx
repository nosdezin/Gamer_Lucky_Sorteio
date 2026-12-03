"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { calculateEntryTotal, toggleSelectedNumber } from "@/lib/entry-selection";

export function RaffleEntry({ raffleId, entryLimit, priceCents, reservedNumbers, currentUserEntryCount }: { raffleId: string; entryLimit: number; priceCents: number; reservedNumbers: number[]; currentUserEntryCount: number }) {
  const [selectedNumbers, setSelectedNumbers] = useState<number[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const price = priceCents === 0 ? "Grátis" : (priceCents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const totalCents = calculateEntryTotal(priceCents, selectedNumbers);
  const total = totalCents === 0 ? "Grátis" : (totalCents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const remainingForUser = Math.max(0, 35 - currentUserEntryCount);

  async function join() {
    if (selectedNumbers.length === 0) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/raffles/${raffleId}/entries`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ numbers: selectedNumbers }),
      });
      const result = await response.json();
      if (!response.ok && result.paymentId) {
        router.push(`/payment/${result.paymentId}`);
        return;
      }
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
          <button key={value} type="button" disabled={reservedNumbers.includes(value) || (!selectedNumbers.includes(value) && selectedNumbers.length >= remainingForUser)} aria-label={reservedNumbers.includes(value) ? `Número ${value} indisponível` : `${selectedNumbers.includes(value) ? "Desmarcar" : "Selecionar"} número ${value}`} aria-pressed={selectedNumbers.includes(value)} className={`number-cell ${selectedNumbers.includes(value) ? "selected" : ""}`} onClick={() => setSelectedNumbers((current) => toggleSelectedNumber(current, value))}>{String(value).padStart(2, "0")}</button>
        ))}
      </div>
      {selectedNumbers.length > 0 && <p className="selected-numbers-summary">{selectedNumbers.length} {selectedNumbers.length === 1 ? "número selecionado" : "números selecionados"} · Total: <strong>{total}</strong></p>}
      <p className="subtle-text">Limite: até 35 números por pessoa neste sorteio. Você já tem {currentUserEntryCount}; pode selecionar mais {remainingForUser}.</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="button button-primary button-wide" disabled={!selectedNumbers.length || busy || (priceCents > 0 && totalCents < 100)} onClick={join}>{busy ? "Processando..." : selectedNumbers.length ? `Participar com ${selectedNumbers.length} ${selectedNumbers.length === 1 ? "número" : "números"}` : "Selecione seus números"}</button>
      {priceCents > 0 && selectedNumbers.length > 0 && totalCents < 100 && <p className="form-error">O total precisa ser de pelo menos R$ 1,00 para abrir o checkout.</p>}
      <p className="subtle-text">O total é calculado no servidor e a participação será confirmada após o pagamento, quando aplicável.</p>
    </section>
  );
}
