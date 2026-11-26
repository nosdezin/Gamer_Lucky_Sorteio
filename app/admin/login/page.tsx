import Link from "next/link";
import { AuthForm } from "@/components/auth-form";

export default function AdminLoginPage() {
  return <main className="auth-page wrap"><div className="auth-art"><span className="brand-mark">S</span><p className="eyebrow">PAINEL DE CONTROLE</p><h1>Administração<br />do Sorteio.</h1><p>Entre com uma conta administradora configurada no servidor.</p><span className="auth-deco">◇</span></div><section className="auth-card"><p className="eyebrow">ÁREA RESTRITA</p><h2>Entrar como admin</h2><p className="auth-muted">Somente administradores autorizados.</p><AuthForm mode="login" adminOnly /><p className="auth-switch"><Link href="/">← Voltar ao site</Link></p></section></main>;
}
