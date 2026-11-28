"use client";

import Image from "next/image";
import { ChangeEvent, FormEvent, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

type RaffleItem = {
  id: string; title: string; prize: string; description: string; imageUrl: string | null; imageAssetId: string | null;
  platform: string;
  priceCents: number; entryLimit: number; status: "OPEN" | "DRAWN"; winnerNumber: number | null;
  paidCount: number; pendingCount: number; entries: { number: number; status: string; user: { name: string; email: string } }[];
};

export function AdminPanel({ raffles }: { raffles: RaffleItem[] }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const imagePreviewRef = useRef<string | null>(null);
  const router = useRouter();

  useEffect(() => () => {
    if (imagePreviewRef.current) URL.revokeObjectURL(imagePreviewRef.current);
  }, []);

  function selectImage(event: ChangeEvent<HTMLInputElement>) {
    if (imagePreviewRef.current) URL.revokeObjectURL(imagePreviewRef.current);
    const file = event.target.files?.[0];
    imagePreviewRef.current = file ? URL.createObjectURL(file) : null;
    setImagePreview(imagePreviewRef.current);
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    const target = event.currentTarget;
    const form = new FormData(target);
    const payload = new FormData();
    payload.append("title", String(form.get("title") ?? ""));
    payload.append("description", String(form.get("description") ?? ""));
    payload.append("prize", String(form.get("prize") ?? ""));
    payload.append("platform", String(form.get("platform") ?? ""));
    payload.append("priceCents", String(Math.round(Number(form.get("price")) * 100)));
    payload.append("entryLimit", String(Number(form.get("entryLimit"))));
    const image = form.get("image");
    if (image instanceof File && image.size > 0) payload.append("image", image);
    try {
      const response = await fetch("/api/admin/raffles", { method: "POST", body: payload });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      target.reset();
      if (imagePreviewRef.current) URL.revokeObjectURL(imagePreviewRef.current);
      imagePreviewRef.current = null;
      setImagePreview(null);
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

  return <><div className="section-heading dashboard-heading"><div><p className="eyebrow">VISÃO GERAL</p><h2>Seus sorteios de jogos</h2></div><span className="admin-count">{raffles.length} no total</span></div><div className="admin-raffle-list">{raffles.map((raffle) => <article className="admin-raffle" key={raffle.id}><div className="admin-raffle-head"><div><span className={`status-pill ${raffle.status === "OPEN" ? "status-live" : "status-paid"}`}>{raffle.status === "OPEN" ? "Em andamento" : "Finalizado"}</span><span className="platform-badge">{raffle.platform === "EPIC" ? "EPIC GAMES" : "STEAM"}</span><h3>{raffle.title}</h3><p>{raffle.prize}</p></div><div className="admin-numbers"><span><strong>{raffle.paidCount}</strong> confirmados</span><span><strong>{raffle.pendingCount}</strong> pendentes</span><span><strong>{raffle.entryLimit}</strong> números</span></div></div><div className="participant-table"><div className="participant-head"><span>NÚMERO</span><span>PARTICIPANTE</span><span>STATUS</span></div>{raffle.entries.length ? raffle.entries.map((entry) => <div className="participant-row" key={entry.number}><span>#{String(entry.number).padStart(2, "0")}</span><span>{entry.user.name} <small>{entry.user.email}</small></span><span>{entry.status === "PAID" ? "Confirmado" : "Pendente"}</span></div>) : <p className="subtle-text">Ainda não há participantes.</p>}</div>{raffle.status === "OPEN" && <div className="draw-controls"><button className="button button-primary" onClick={() => draw(raffle.id, "random")}>Sortear um número</button><form onSubmit={(event) => { event.preventDefault(); const value = Number(new FormData(event.currentTarget).get("number")); void draw(raffle.id, "fixed", value); }}><input name="number" type="number" min={1} max={raffle.entryLimit} placeholder="Número definido" required /><button className="button button-outline">Finalizar com número</button></form></div>}{raffle.status === "DRAWN" && <p className="winner-box compact-winner">Número sorteado: <strong>#{String(raffle.winnerNumber).padStart(2, "0")}</strong>{raffle.paidCount === 0 && <span> · Sem participante confirmado nesse número</span>}</p>}</article>)}</div>  <section className="create-raffle"><p className="eyebrow">NOVO SORTEIO</p><h2>Criar sorteio de jogo</h2><form className="raffle-form" onSubmit={create}><label>Nome do sorteio<input name="title" required minLength={3} maxLength={100} /></label><label>Jogo ou edição<input name="prize" required maxLength={160} placeholder="Ex.: Hollow Knight: Silksong" /></label><label>Loja da chave<select name="platform" defaultValue="STEAM"><option value="STEAM">Steam</option><option value="EPIC">Epic Games Store</option></select></label><label>Descrição<textarea name="description" rows={4} required minLength={10} maxLength={3000} placeholder="Inclua detalhes sobre a chave e a plataforma." /></label><label>Foto do jogo<input name="image" type="file" accept="image/png,image/jpeg,image/webp" onChange={selectImage} /><small>PNG, JPG ou WebP, até 5 MB. Recomendado: 2000 × 900 px (proporção 20:9); mantenha o assunto centralizado.</small></label>{imagePreview && <Image src={imagePreview} alt="Prévia da foto do jogo" width={560} height={252} unoptimized className="raffle-upload-preview" />}<div className="form-row"><label>Preço por número (R$)<input name="price" type="number" min="0" max="1000000" step="0.01" defaultValue="0" required /></label><label>Quantidade de números<input name="entryLimit" type="number" min="2" max="500" required defaultValue="100" /></label></div>{error && <p className="form-error" role="alert">{error}</p>}<button className="button button-primary" disabled={busy}>{busy ? "Criando..." : "Criar sorteio"}</button></form></section></>;
}
