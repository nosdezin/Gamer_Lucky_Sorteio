"use client";

import { FormEvent, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { LoadingOverlay } from "@/components/loading-overlay";

export function AccountDeletionForm() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [isPending, startTransition] = useTransition();

  async function removeAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!confirmed) {
      setError("Marque a confirmação para continuar.");
      return;
    }

    const form = new FormData(event.currentTarget);
    setBusy(true);
    try {
      const response = await fetch("/api/profile", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: form.get("password") }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Não foi possível excluir a conta.");
      startTransition(() => {
        router.replace("/");
        router.refresh();
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível excluir a conta.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="delete-account-card" aria-labelledby="delete-account-heading">
      {(busy || isPending) && <LoadingOverlay label="Excluindo sua conta..." />}
      <p className="eyebrow">AÇÃO PERMANENTE</p>
      <h2 id="delete-account-heading">Excluir minha conta</h2>
      <p>Seu perfil e histórico de participações serão removidos. Esta ação não pode ser desfeita.</p>
      <form className="form-stack" onSubmit={removeAccount}>
        <label>Senha atual<input name="password" type="password" autoComplete="current-password" required maxLength={128} /></label>
        <label className="delete-confirmation"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} /> Entendo que a exclusão é permanente.</label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="button button-danger" disabled={busy || isPending}>Excluir minha conta</button>
      </form>
    </section>
  );
}
