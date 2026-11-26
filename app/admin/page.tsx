import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { LogoutButton } from "@/components/logout-button";
import { AdminPanel } from "@/components/admin-panel";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/admin/login");
  if (user.role !== "ADMIN") redirect("/dashboard");
  const raffles = await db.raffle.findMany({
    include: { entries: { select: { id: true, status: true, number: true, user: { select: { name: true, email: true } } } } },
    orderBy: { createdAt: "desc" },
  });
  const serialized = raffles.map((raffle) => ({
    ...raffle,
    createdAt: raffle.createdAt.toISOString(),
    drawnAt: raffle.drawnAt?.toISOString() ?? null,
    paidCount: raffle.entries.filter((entry) => entry.status === "PAID").length,
    pendingCount: raffle.entries.filter((entry) => entry.status === "PENDING").length,
  }));
  return <main className="dashboard-page wrap"><div className="dashboard-top"><div><p className="eyebrow">PAINEL DE CONTROLE</p><h1>Olá, {user.name.split(" ")[0]} <span>✦</span></h1><p>Gerencie seus sorteios com transparência.</p></div><LogoutButton /></div><AdminPanel raffles={serialized} /></main>;
}
