"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { LoadingOverlay } from "@/components/loading-overlay";

export function LogoutButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [isPending, startTransition] = useTransition();

  async function logout() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error("Não foi possível encerrar sua sessão. Tente novamente.");
      startTransition(() => {
        router.replace("/");
        router.refresh();
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível encerrar sua sessão.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {(busy || isPending) && <LoadingOverlay label="Saindo da sua conta..." />}
      <div className="logout-control">
        <button className="button button-quiet" onClick={logout} disabled={busy || isPending}>Sair</button>
        {error && <span className="form-error" role="alert">{error}</span>}
      </div>
    </>
  );
}
