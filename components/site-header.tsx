"use client";

import Link from "next/link";
import Image from "next/image";
import { useEffect, useState } from "react";
import { BrandLogo } from "@/components/brand-logo";

type HeaderUser = { name: string; role: "USER" | "ADMIN"; avatarUrl: string | null; avatarImageId: string | null } | null;

export function SiteHeader({ user }: { user: HeaderUser }) {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const saved = localStorage.getItem("sorteio-theme");
    const enabled = saved === "dark" || (!saved && window.matchMedia("(prefers-color-scheme: dark)").matches);
    setDark(enabled);
    document.documentElement.dataset.theme = enabled ? "dark" : "light";
  }, []);

  function toggleTheme() {
    const next = !dark;
    setDark(next);
    document.documentElement.dataset.theme = next ? "dark" : "light";
    localStorage.setItem("sorteio-theme", next ? "dark" : "light");
  }

  return (
    <header className="site-header">
      <Link href="/" className="brand" aria-label="Gamer Lucky — início">
        <BrandLogo />
      </Link>
      <nav aria-label="Navegação principal">
        <Link href="/#sorteios">Jogos em sorteio</Link>
        {user && <Link href={user.role === "ADMIN" ? "/admin" : "/dashboard"}>{user.role === "ADMIN" ? "Painel admin" : "Minha cartela"}</Link>}
      </nav>
      <div className="header-actions">
        <button className="theme-toggle" onClick={toggleTheme} aria-label="Alternar tema">{dark ? "☀" : "☾"}</button>
        {user ? (
          <Link className="header-avatar" href="/perfil" aria-label={`Configurar perfil de ${user.name}`}>
            {user.avatarImageId || user.avatarUrl ? <Image src={user.avatarImageId ? `/api/images/${user.avatarImageId}` : user.avatarUrl!} alt="" width={40} height={40} unoptimized /> : <span>{user.name.trim().charAt(0).toUpperCase()}</span>}
          </Link>
        ) : (
          <>
            <Link className="button button-quiet header-login" href="/login">Entrar</Link>
            <Link className="button button-primary header-signup" href="/register">Criar conta</Link>
          </>
        )}
      </div>
    </header>
  );
}
