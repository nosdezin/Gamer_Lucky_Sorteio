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
    include: {
      entries: {
        select: {
          userId: true,
          status: true,
          number: true,
          user: { select: { name: true, instagramHandle: true, xHandle: true } },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });
  const serialized = raffles.map((raffle) => {
    const winnerEntry = raffle.entries.find((entry) =>
      entry.status === "PAID" && entry.number === raffle.winnerNumber && entry.userId === raffle.winnerUserId,
    );
    return {
      ...raffle,
      entries: raffle.entries.map(({ number, status, user }) => ({ number, status, user: { name: user.name } })),
      winner: winnerEntry ? {
        name: winnerEntry.user.name,
        instagramHandle: winnerEntry.user.instagramHandle,
        xHandle: winnerEntry.user.xHandle,
      } : null,
      createdAt: raffle.createdAt.toISOString(),
      drawnAt: raffle.drawnAt?.toISOString() ?? null,
      endsAt: raffle.endsAt?.toISOString() ?? null,
      paidCount: raffle.entries.filter((entry) => entry.status === "PAID").length,
      pendingCount: raffle.entries.filter((entry) => entry.status === "PENDING").length,
    };
  });
  return <main className="dashboard-page wrap"><div className="dashboard-top"><div><p className="eyebrow">PAINEL DE CONTROLE</p><h1>Olá, {user.name.split(" ")[0]} <span>✦</span></h1><p>Gerencie os sorteios de chaves de jogos.</p></div><LogoutButton /></div><p className="subtle-text">No plano Hobby, as reservas vencem à próxima meia-noite de Brasília, em até 24 horas. No campo de encerramento, a data escolhida vale até 00:00 de Brasília; o horário selecionado será ignorado.</p><AdminPanel raffles={serialized} /></main>;
}
