"use client";

import Link from "next/link";
import { FormEvent, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { LoadingOverlay } from "@/components/loading-overlay";

export function PasswordRecoveryForm({ mode }: { mode: "request" | "reset" }) {
  const [busy, setBusy] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const router = useRouter();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    setBusy(true);
    const form = Object.fromEntries(new FormData(event.currentTarget).entries());
    try {
      const response = await fetch(`/api/auth/${mode === "request" ? "forgot-password" : "reset-password"}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Não foi possível continuar.");
      if (mode === "request") {
        setMessage(result.message);
      } else {
        startTransition(() => router.push("/login?senha=alterada"));
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível continuar.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {(busy || isPending) && <LoadingOverlay label={mode === "request" ? "Solicitando código..." : "Redefinindo senha..."} />}
      <form className="form-stack" onSubmit={submit}>
        <label>E-mail da conta<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
        {mode === "reset" && (
          <>
            <label>Código de 6 dígitos<input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" minLength={6} maxLength={6} required /></label>
            <label>Nova senha<input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required /><small>Use de 12 a 128 caracteres.</small></label>
          </>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
        {message && <p className="recovery-success" role="status">{message}</p>}
        <button className="button button-primary button-wide" disabled={busy || isPending}>{busy ? "Aguarde..." : mode === "request" ? "Enviar código" : "Redefinir senha"}</button>
      </form>
      {mode === "request" && message && <p className="auth-switch"><Link href="/redefinir-senha">Já recebeu o código? Redefina sua senha</Link></p>}
      <p className="auth-switch"><Link href="/login">Voltar ao login</Link></p>
    </>
  );
}
