import Link from "next/link";
import { AuthForm } from "@/components/auth-form";
import { BrandLogo } from "@/components/brand-logo";

export default function RegisterPage() {
  return <main className="auth-page wrap"><div className="auth-art"><BrandLogo /><p className="eyebrow">SUA PRÓXIMA FASE COMEÇA AQUI</p><h1>Novas chaves.<br />Novos mundos.</h1><p>Crie sua conta e concorra a jogos Steam e Epic.</p><span className="auth-deco">✦</span></div><section className="auth-card"><p className="eyebrow">É RÁPIDO E GRATUITO</p><h2>Crie sua conta</h2><p className="auth-muted">Preencha seus dados para começar.</p><AuthForm mode="register" /><p className="auth-switch">Já tem uma conta? <Link href="/login">Entrar</Link></p></section></main>;
}
