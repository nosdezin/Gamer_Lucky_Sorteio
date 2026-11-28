import Link from "next/link";
import { AuthForm } from "@/components/auth-form";
import { BrandLogo } from "@/components/brand-logo";

export default function AdminLoginPage() {
  return <main className="auth-page wrap"><div className="auth-art"><BrandLogo /><p className="eyebrow">PAINEL DE CONTROLE</p><h1>Gamer Lucky<br />Admin.</h1><p>Gerencie seus sorteios de chaves Steam e Epic.</p><span className="auth-deco">◇</span></div><section className="auth-card"><p className="eyebrow">ÁREA RESTRITA</p><h2>Entrar como admin</h2><p className="auth-muted">Somente administradores autorizados.</p><AuthForm mode="login" adminOnly /><p className="auth-switch"><Link href="/">← Voltar ao site</Link></p></section></main>;
}
