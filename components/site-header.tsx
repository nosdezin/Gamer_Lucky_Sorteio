"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

export function SiteHeader() {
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
      <Link href="/" className="brand"><span className="brand-mark">S</span> sorteio<span className="brand-dot">.</span></Link>
      <nav aria-label="Navegação principal">
        <Link href="/#sorteios">Sorteios</Link>
        <Link href="/dashboard">Minha conta</Link>
      </nav>
      <div className="header-actions">
        <button className="theme-toggle" onClick={toggleTheme} aria-label="Alternar tema">{dark ? "☀" : "☾"}</button>
        <Link className="button button-quiet header-login" href="/login">Entrar</Link>
        <Link className="button button-primary header-signup" href="/register">Criar conta</Link>
      </div>
    </header>
  );
}
