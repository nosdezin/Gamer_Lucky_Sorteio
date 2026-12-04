"use client";

import Image from "next/image";
import Link from "next/link";
import { ChangeEvent, FormEvent, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { LoadingOverlay } from "@/components/loading-overlay";
import { RafflePlatformBadges } from "@/components/raffle-platform-badges";
import { RAFFLE_PLATFORMS } from "@/lib/raffle-platforms";
import { raffleEndDateInputToIso } from "@/lib/reservation-schedule";

type RaffleItem = {
  id: string; title: string; prize: string; description: string; imageUrl: string | null; imageAssetId: string | null;
  platform: string; platforms?: string;
  priceCents: number; entryLimit: number; status: "OPEN" | "DRAWN" | "CANCELLED"; winnerNumber: number | null; endsAt?: string | null;
  paidCount: number; pendingCount: number;
  winner: { name: string; instagramHandle: string | null; xHandle: string | null } | null;
  entries: { number: number; status: string; user: { name: string } }[];
};

export function AdminPanel({ raffles }: { raffles: RaffleItem[] }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadingLabel, setLoadingLabel] = useState("");
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [selectedPlatforms, setSelectedPlatforms] = useState<string[]>(["STEAM"]);
  const [raffleToCancel, setRaffleToCancel] = useState<RaffleItem | null>(null);
  const imagePreviewRef = useRef<string | null>(null);
  const cancelDialogRef = useRef<HTMLElement>(null);
  const actionInFlight = useRef(false);
  const router = useRouter();

  useEffect(() => () => {
    if (imagePreviewRef.current) URL.revokeObjectURL(imagePreviewRef.current);
  }, []);

  useEffect(() => {
    if (!raffleToCancel) return;
    const dialog = cancelDialogRef.current;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusable = () => [...(dialog?.querySelectorAll<HTMLElement>('button:not(:disabled), [href], [tabindex]:not([tabindex="-1"])') ?? [])];
    focusable()[0]?.focus();
    function trapFocus(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setRaffleToCancel(null);
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusable();
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", trapFocus);
    return () => {
      document.removeEventListener("keydown", trapFocus);
      previousFocus?.focus();
    };
  }, [raffleToCancel]);

  function selectImage(event: ChangeEvent<HTMLInputElement>) {
    if (imagePreviewRef.current) URL.revokeObjectURL(imagePreviewRef.current);
    const file = event.target.files?.[0];
    imagePreviewRef.current = file ? URL.createObjectURL(file) : null;
    setImagePreview(imagePreviewRef.current);
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (actionInFlight.current) return;
    actionInFlight.current = true;
    setError("");
    if (!selectedPlatforms.length) {
      setError("Selecione ao menos uma plataforma.");
      actionInFlight.current = false;
      return;
    }
    setBusy(true);
    setLoadingLabel("Criando sorteio...");
    const target = event.currentTarget;
    const form = new FormData(target);
    const payload = new FormData();
    payload.append("title", String(form.get("title") ?? ""));
    payload.append("description", String(form.get("description") ?? ""));
    payload.append("prize", String(form.get("prize") ?? ""));
    payload.append("platform", selectedPlatforms[0] ?? "");
    payload.append("platforms", JSON.stringify(selectedPlatforms));
    const rawEndsAt = String(form.get("endsAt") ?? "");
    if (rawEndsAt) {
      const endsAt = raffleEndDateInputToIso(rawEndsAt);
      if (!endsAt || new Date(endsAt).getTime() <= Date.now()) {
        setError("A data de encerramento precisa estar no futuro.");
        actionInFlight.current = false;
        return;
      }
      payload.append("endsAt", endsAt);
    } else {
      payload.append("endsAt", "");
    }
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
      setSelectedPlatforms(["STEAM"]);
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível criar o sorteio.");
    } finally {
      actionInFlight.current = false;
      setBusy(false);
      setLoadingLabel("");
    }
  }

  async function draw(raffleId: string, mode: "random" | "fixed", number?: number) {
    if (actionInFlight.current) return;
    actionInFlight.current = true;
    setError("");
    setBusy(true);
    setLoadingLabel(mode === "random" ? "Sorteando número..." : "Finalizando sorteio...");
    try {
      const response = await fetch(`/api/admin/raffles/${raffleId}/draw`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode, number }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Não foi possível finalizar o sorteio.");
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível finalizar o sorteio.");
    } finally {
      actionInFlight.current = false;
      setBusy(false);
      setLoadingLabel("");
    }
  }

  async function cancelRaffle() {
    if (!raffleToCancel || actionInFlight.current) return;
    actionInFlight.current = true;
    setError("");
    setBusy(true);
    setLoadingLabel("Cancelando sorteio...");
    try {
      const response = await fetch(`/api/admin/raffles/${encodeURIComponent(raffleToCancel.id)}`, { method: "DELETE" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Não foi possível cancelar o sorteio.");
      setRaffleToCancel(null);
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível cancelar o sorteio.");
    } finally {
      actionInFlight.current = false;
      setBusy(false);
      setLoadingLabel("");
    }
  }

  return <>{busy && <LoadingOverlay label={loadingLabel} />}
    {raffleToCancel && <div className="confirm-dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setRaffleToCancel(null); }}>
      <section ref={cancelDialogRef} className="confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="cancel-raffle-title" aria-describedby="cancel-raffle-description" tabIndex={-1}>
        <span className="confirm-dialog-icon" aria-hidden="true">!</span>
        <p className="eyebrow">CANCELAR SORTEIO</p>
        <h2 id="cancel-raffle-title">Cancelar {raffleToCancel.title}?</h2>
        <p id="cancel-raffle-description">O sorteio será encerrado e os números aguardando pagamento serão liberados. Esta ação não pode ser desfeita. Sorteios com números pagos exigem reembolso primeiro.</p>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="confirm-dialog-actions">
          <button type="button" className="button button-outline" disabled={busy} onClick={() => setRaffleToCancel(null)}>Voltar</button>
          <button type="button" className="button button-danger" disabled={busy} onClick={() => void cancelRaffle()}>{busy ? "Cancelando..." : "Confirmar cancelamento"}</button>
        </div>
      </section>
    </div>}
    <div className="section-heading dashboard-heading">
      <div>
        <p className="eyebrow">VISÃO GERAL</p>
        <h2>Seus sorteios de jogos</h2>
      </div>
      <span className="admin-count">{raffles.length} no total</span>
    </div>
    <div className="admin-raffle-list">
      {raffles.map((raffle) => (
        <article className="admin-raffle" key={raffle.id}>
          <div className="admin-raffle-head">
            <div>
              <span className={`status-pill ${raffle.status === "OPEN" ? "status-live" : "status-paid"}`}>
                {raffle.status === "OPEN" ? "Em andamento" : raffle.status === "CANCELLED" ? "Cancelado" : "Finalizado"}
              </span>
              <RafflePlatformBadges platforms={raffle.platforms} platform={raffle.platform} />
              <h3>{raffle.title}</h3>
              <p>{raffle.prize}</p>
              {raffle.endsAt && <p>Encerra em {new Date(raffle.endsAt).toLocaleString("pt-BR")}</p>}
            </div>
            <div className="admin-numbers">
              <span><strong>{raffle.paidCount}</strong> confirmados</span>
              <span><strong>{raffle.pendingCount}</strong> pendentes</span>
              <span><strong>{raffle.entryLimit}</strong> números</span>
            </div>
          </div>
          <div className="participant-table">
            <div className="participant-head"><span>NÚMERO</span><span>PARTICIPANTE</span><span>STATUS</span></div>
            {raffle.entries.length ? raffle.entries.map((entry) => (
              <div className="participant-row" key={entry.number}>
                <span>#{String(entry.number).padStart(2, "0")}</span>
                <span>{entry.user.name}</span>
                <span>{entry.status === "PAID" ? "Confirmado" : "Pendente"}</span>
              </div>
            )) : <p className="subtle-text">Ainda não há participantes.</p>}
          </div>
          <div className="admin-raffle-actions">
            <Link href={`/sorteios/${raffle.id}`} className="button button-outline">Ver sorteio</Link>
            {raffle.status === "OPEN" && (
              <div className="draw-controls">
                <button className="button button-primary" disabled={busy} onClick={() => draw(raffle.id, "random")}>Sortear um número</button>
                <form onSubmit={(event) => { event.preventDefault(); const value = Number(new FormData(event.currentTarget).get("number")); void draw(raffle.id, "fixed", value); }}>
                  <input name="number" type="number" min={1} max={raffle.entryLimit} placeholder="Número definido" required disabled={busy} />
                  <button className="button button-outline" disabled={busy}>Finalizar com número</button>
                </form>
                <button type="button" className="button button-outline button-danger-outline" disabled={busy} onClick={() => setRaffleToCancel(raffle)}>Cancelar sorteio</button>
              </div>
            )}
          </div>
          {raffle.status === "DRAWN" && (
            <div className="winner-box compact-winner">
              <span>NÚMERO SORTEADO</span>
              <strong>#{String(raffle.winnerNumber).padStart(2, "0")}</strong>
              {raffle.winner ? (
                <div className="raffle-winner-profile">
                  <b>Ganhador: {raffle.winner.name}</b>
                  {raffle.winner.instagramHandle && <span>Instagram: @{raffle.winner.instagramHandle.replace(/^@/, "")}</span>}
                  {raffle.winner.xHandle && <span>X: @{raffle.winner.xHandle.replace(/^@/, "")}</span>}
                </div>
              ) : <p>Nenhum participante confirmado escolheu esse número.</p>}
            </div>
          )}
        </article>
      ))}
    </div>
    <section className="create-raffle">
      <p className="eyebrow">NOVO SORTEIO</p>
      <h2>Criar sorteio de jogo</h2>
      <form className="raffle-form" onSubmit={create}>
        <label>Nome do sorteio<input name="title" required minLength={3} maxLength={100} disabled={busy} /></label>
        <label>Jogo ou edição<input name="prize" required maxLength={160} disabled={busy} /></label>
        <fieldset className="platform-selector" disabled={busy}>
          <legend>Plataformas disponíveis</legend>
          <p>Selecione uma ou mais lojas para esta chave.</p>
          <div className="platform-options">
            {RAFFLE_PLATFORMS.map((platform) => (
              <label className={`platform-option${selectedPlatforms.includes(platform.value) ? " selected" : ""}`} key={platform.value}>
                <input type="checkbox" checked={selectedPlatforms.includes(platform.value)} onChange={(event) => setSelectedPlatforms((current) => event.target.checked ? [...current, platform.value] : current.filter((value) => value !== platform.value))} />
                <span>{platform.label}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <label>Encerramento do sorteio (opcional)
          <input name="endsAt" type="date" disabled={busy} />
          <small>O sorteio encerra à meia-noite de Brasília na data escolhida. O pagamento vence nesse corte diário, em até 24 horas.</small>
        </label>
        <label>Descrição<textarea name="description" rows={4} required minLength={10} maxLength={3000} placeholder="Inclua detalhes sobre a chave e a plataforma." disabled={busy} /></label>
        <label>Foto do jogo
          <input name="image" type="file" accept="image/png,image/jpeg,image/webp" onChange={selectImage} disabled={busy} />
          <small>PNG, JPG ou WebP, até 5 MB. Recomendado: 2000 × 900 px (proporção 20:9); mantenha o assunto centralizado.</small>
        </label>
        {imagePreview && <Image src={imagePreview} alt="Prévia da foto do jogo" width={560} height={252} unoptimized className="raffle-upload-preview" />}
        <div className="form-row">
          <label>Preço por número (R$)<input name="price" type="number" min="0" max="1000000" step="0.01" defaultValue="0" required disabled={busy} /></label>
          <label>Quantidade de números<input name="entryLimit" type="number" min="2" max="500" required defaultValue="100" disabled={busy} /></label>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button type="submit" className="button button-primary" disabled={busy}>{busy ? "Criando..." : "Criar sorteio"}</button>
      </form>
    </section></>;
}
