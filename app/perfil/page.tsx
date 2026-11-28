import Image from "next/image";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { ProfileForm } from "@/components/profile-form";
import { LogoutButton } from "@/components/logout-button";

export default async function ProfilePage({ searchParams }: { searchParams: Promise<{ onboarding?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const params = await searchParams;

  return (
    <main className="dashboard-page wrap profile-page">
      <div className="dashboard-top">
        <div><p className="eyebrow">SUA CONTA</p><h1>Configurar perfil</h1><p>Atualize seus dados de contato e sua foto.</p></div>
        <LogoutButton />
      </div>
      <section className="profile-card">
        <div className="profile-card-heading">
          {user.avatarImageId || user.avatarUrl ? <Image src={user.avatarImageId ? `/api/images/${user.avatarImageId}` : user.avatarUrl!} alt="" width={64} height={64} unoptimized className="profile-preview" /> : <span className="profile-preview profile-initial">{user.name.trim().charAt(0).toUpperCase()}</span>}
          <div><h2>Seus dados</h2><p>O e-mail da conta não pode ser alterado por aqui.</p></div>
        </div>
        <ProfileForm profile={user} onboarding={params.onboarding === "1"} />
      </section>
    </main>
  );
}
