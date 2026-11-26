import Link from "next/link";
import { AuthForm } from "@/components/auth-form";

export default function RegisterPage() {
  return <main className="auth-page wrap"><div className="auth-art"><span className="brand-mark">S</span><p className="eyebrow">SUA SORTE COMEÇA AQUI</p><h1>O próximo<br />sortudo pode<br />ser você.</h1><p>Crie sua conta e escolha seu primeiro número.</p><span className="auth-deco">✦</span></div><section className="auth-card"><p className="eyebrow">É RÁPIDO E GRATUITO</p><h2>Crie sua conta</h2><p className="auth-muted">Preencha seus dados para começar.</p><AuthForm mode="register" /><p className="auth-switch">Já tem uma conta? <Link href="/login">Entrar</Link></p></section></main>;
}
