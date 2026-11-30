import { BrandLogo } from "@/components/brand-logo";
import { PasswordRecoveryForm } from "@/components/password-recovery-form";

export default function ForgotPasswordPage() {
  return (
    <main className="auth-page wrap">
      <div className="auth-art"><BrandLogo /><p className="eyebrow">RECUPERE O ACESSO</p><h1>Vamos encontrar<br />sua próxima fase.</h1><p>Enviaremos um código temporário para o e-mail associado à sua conta.</p><span className="auth-deco">✦</span></div>
      <section className="auth-card"><p className="eyebrow">ESQUECEU A SENHA?</p><h2>Receba seu código</h2><p className="auth-muted">Informe o e-mail cadastrado. Por segurança, a resposta não confirma se a conta existe.</p><PasswordRecoveryForm mode="request" /></section>
    </main>
  );
}
