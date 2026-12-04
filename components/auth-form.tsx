"use client";

import { FormEvent, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { LoadingOverlay } from "@/components/loading-overlay";

export function AuthForm({ mode, adminOnly = false }: { mode: "login" | "register"; adminOnly?: boolean }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    const values = Object.fromEntries(new FormData(event.currentTarget).entries());
    try {
      throw new Error("Não Conectado no Banco de Dados!");
      const response = await fetch(`/api/auth/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Não foi possível continuar.");
      if (adminOnly && result.user.role !== "ADMIN") throw new Error("Esta conta não tem acesso de administrador.");
      startTransition(() => {
        router.push(result.user.role === "ADMIN" ? "/admin" : mode === "register" || !result.user.profileCompleted ? "/perfil?onboarding=1" : "/dashboard");
        router.refresh();
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Erro inesperado.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
    {(busy || isPending) && <LoadingOverlay label={mode === "login" ? "Entrando na sua conta..." : "Criando sua conta..."} />}
    <form className="form-stack" onSubmit={submit}>
      {mode === "register" && <label>Nome completo<input name="name" autoComplete="name" required minLength={2} maxLength={80} /></label>}
      <label>E-mail<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
      <label>Senha<input name="password" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} required minLength={mode === "register" ? 12 : 1} maxLength={128} />{mode === "register" && <small>Use pelo menos 12 caracteres. Caracteres especiais são permitidos.</small>}</label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="button button-primary button-wide" disabled={busy}>{busy ? "Aguarde..." : mode === "login" ? "Entrar na conta" : "Criar minha conta"}</button>
    </form>
    </>
  );
}
