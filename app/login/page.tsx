import Link from "next/link";
import { AuthForm } from "@/components/auth-form";
import { BrandLogo } from "@/components/brand-logo";

export default function LoginPage() {
  return <main className="auth-page wrap"><div className="auth-art"><BrandLogo /><p className="eyebrow">BOM TER VOCÊ DE VOLTA</p><h1>Seu próximo<br />jogo te espera.</h1><p>Acompanhe suas chaves Steam e Epic e participe de novas chances.</p><span className="auth-deco">✦</span></div><section className="auth-card"><p className="eyebrow">ENTRE NA SUA CONTA</p><h2>Boas-vindas!</h2><p className="auth-muted">Acesse sua conta para continuar.</p><AuthForm mode="login" /><p className="auth-switch"><Link href="/esqueci-senha">Esqueci minha senha</Link></p><p className="auth-switch">Ainda não tem uma conta? <Link href="/register">Cadastre-se</Link></p></section></main>;
}
