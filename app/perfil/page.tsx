import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { ProfileForm } from "@/components/profile-form";
import { LogoutButton } from "@/components/logout-button";

export default async function ProfilePage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const onboarding = !user.profileCompleted;

  return (
    <main className="dashboard-page wrap profile-page">
      <div className="dashboard-top">
        <div><p className="eyebrow">{onboarding ? "BEM-VINDO À SUA CARTELA" : "SUA CARTELA"}</p><h1>{onboarding ? "Seu último passo" : "Configurar perfil"}</h1><p>{onboarding ? "Só falta adicionar um contato para entrar nos sorteios." : "Atualize seus dados de contato e sua foto."}</p></div>
        <LogoutButton />
      </div>
      <section className={`profile-card ${onboarding ? "profile-card-onboarding" : ""}`}>
        {!onboarding && <div className="profile-card-heading">
          <div><h2>Seus dados</h2><p>O e-mail da conta não pode ser alterado por aqui.</p></div>
        </div>}
        <ProfileForm profile={user} onboarding={onboarding} />
      </section>
    </main>
  );
}
