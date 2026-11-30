import { BrandLogo } from "@/components/brand-logo";
import { PasswordRecoveryForm } from "@/components/password-recovery-form";

export default function ResetPasswordPage() {
  return (
    <main className="auth-page wrap">
      <div className="auth-art"><BrandLogo /><p className="eyebrow">NOVA SENHA</p><h1>Volte ao jogo<br />com segurança.</h1><p>O código enviado ao seu e-mail expira após 10 minutos e só pode ser usado uma vez.</p><span className="auth-deco">✦</span></div>
      <section className="auth-card"><p className="eyebrow">REDEFINIÇÃO SEGURA</p><h2>Crie uma nova senha</h2><p className="auth-muted">Digite o mesmo e-mail, o código de 6 dígitos e uma nova senha.</p><PasswordRecoveryForm mode="reset" /></section>
    </main>
  );
}
