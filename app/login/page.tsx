import Link from "next/link";
import { AuthForm } from "@/components/auth-form";

export default function LoginPage() {
  return <main className="auth-page wrap"><div className="auth-art"><span className="brand-mark">S</span><p className="eyebrow">BOM TER VOCÊ DE VOLTA</p><h1>A sua próxima<br />chance te espera.</h1><p>Acompanhe seus números e participe de novos sorteios.</p><span className="auth-deco">✦</span></div><section className="auth-card"><p className="eyebrow">ENTRE NA SUA CONTA</p><h2>Boas-vindas!</h2><p className="auth-muted">Acesse sua conta para continuar.</p><AuthForm mode="login" /><p className="auth-switch">Ainda não tem uma conta? <Link href="/register">Cadastre-se</Link></p></section></main>;
}
