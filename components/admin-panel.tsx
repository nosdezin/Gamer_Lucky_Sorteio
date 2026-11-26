"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";

type RaffleItem = {
  id: string; title: string; prize: string; description: string; imageUrl: string | null;
  priceCents: number; entryLimit: number; status: "OPEN" | "DRAWN"; winnerNumber: number | null;
  paidCount: number; pendingCount: number; entries: { number: number; status: string; user: { name: string; email: string } }[];
};

export function AdminPanel({ raffles }: { raffles: RaffleItem[] }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    const target = event.currentTarget;
    const form = new FormData(target);
    const payload = {
      title: form.get("title"),
      description: form.get("description"),
      prize: form.get("prize"),
      imageUrl: form.get("imageUrl"),
      priceCents: Math.round(Number(form.get("price")) * 100),
      entryLimit: Number(form.get("entryLimit")),
    };
    try {
      const response = await fetch("/api/admin/raffles", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      target.reset();
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível criar o sorteio.");
    } finally {
      setBusy(false);
    }
  }

  async function draw(raffleId: string, mode: "random" | "fixed", number?: number) {
    setError("");
    const response = await fetch(`/api/admin/raffles/${raffleId}/draw`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode, number }) });
    const result = await response.json();
    if (!response.ok) setError(result.error);
    else router.refresh();
  }

  return <><div className="section-heading dashboard-heading"><div><p className="eyebrow">VISÃO GERAL</p><h2>Seus sorteios</h2></div><span className="admin-count">{raffles.length} no total</span></div><div className="admin-raffle-list">{raffles.map((raffle) => <article className="admin-raffle" key={raffle.id}><div className="admin-raffle-head"><div><span className={`status-pill ${raffle.status === "OPEN" ? "status-live" : "status-paid"}`}>{raffle.status === "OPEN" ? "Em andamento" : "Finalizado"}</span><h3>{raffle.title}</h3><p>{raffle.prize}</p></div><div className="admin-numbers"><span><strong>{raffle.paidCount}</strong> confirmados</span><span><strong>{raffle.pendingCount}</strong> pendentes</span><span><strong>{raffle.entryLimit}</strong> números</span></div></div><div className="participant-table"><div className="participant-head"><span>NÚMERO</span><span>PARTICIPANTE</span><span>STATUS</span></div>{raffle.entries.length ? raffle.entries.map((entry) => <div className="participant-row" key={entry.number}><span>#{String(entry.number).padStart(2, "0")}</span><span>{entry.user.name} <small>{entry.user.email}</small></span><span>{entry.status === "PAID" ? "Confirmado" : "Pendente"}</span></div>) : <p className="subtle-text">Ainda não há participantes.</p>}</div>{raffle.status === "OPEN" && <div className="draw-controls"><button className="button button-primary" onClick={() => draw(raffle.id, "random")}>Sortear um número</button><form onSubmit={(event) => { event.preventDefault(); const value = Number(new FormData(event.currentTarget).get("number")); void draw(raffle.id, "fixed", value); }}><input name="number" type="number" min={1} max={raffle.entryLimit} placeholder="Número definido" required /><button className="button button-outline">Finalizar com número</button></form></div>}{raffle.status === "DRAWN" && <p className="winner-box compact-winner">Número sorteado: <strong>#{String(raffle.winnerNumber).padStart(2, "0")}</strong>{raffle.paidCount === 0 && <span> · Sem participante confirmado nesse número</span>}</p>}</article>)}</div><section className="create-raffle"><p className="eyebrow">NOVO SORTEIO</p><h2>Criar sorteio</h2><form className="raffle-form" onSubmit={create}><label>Nome do sorteio<input name="title" required minLength={3} maxLength={100} /></label><label>Prêmio<input name="prize" required maxLength={160} /></label><label>Descrição<textarea name="description" rows={4} required minLength={10} maxLength={3000} /></label><label>URL da imagem (opcional)<input name="imageUrl" type="url" maxLength={2048} /></label><div className="form-row"><label>Preço por número (R$)<input name="price" type="number" min="0" max="1000000" step="0.01" defaultValue="0" required /></label><label>Quantidade de números<input name="entryLimit" type="number" min="2" max="500" required defaultValue="100" /></label></div>{error && <p className="form-error" role="alert">{error}</p>}<button className="button button-primary" disabled={busy}>{busy ? "Criando..." : "Criar sorteio"}</button></form></section></>;
}
