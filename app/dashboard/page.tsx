import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { LogoutButton } from "@/components/logout-button";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role === "ADMIN") redirect("/admin");
  const entries = await db.entry.findMany({
    where: { userId: user.id },
    include: { raffle: true, payment: true },
    orderBy: { createdAt: "desc" },
  });
  const open = await db.raffle.findMany({
    where: { status: "OPEN" },
    include: { entries: { where: { status: "PAID" }, select: { id: true } } },
    orderBy: { createdAt: "desc" },
    take: 4,
  });
  return <main className="dashboard-page wrap"><div className="dashboard-top"><div><p className="eyebrow">SEU ESPAÇO</p><h1>Olá, {user.name.split(" ")[0]} <span>✦</span></h1><p>Acompanhe seus números e fique de olho nas próximas chances.</p></div><LogoutButton /></div>
    <div className="stat-grid"><article><span>Números escolhidos</span><strong>{entries.length}</strong><small>em todos os jogos</small></article><article><span>Aguardando pagamento</span><strong>{entries.filter((entry) => entry.status === "PENDING").length}</strong><small>confirme para participar</small></article><article><span>Jogos em sorteio</span><strong>{open.length}</strong><small>novas chances para você</small></article></div>
    <div className="section-heading dashboard-heading"><div><p className="eyebrow">SUA JORNADA</p><h2>Meus números</h2></div></div>
    {entries.length ? <div className="entries-list">{entries.map((entry) => <article key={entry.id} className="entry-row"><div className="entry-number">#{String(entry.number).padStart(2, "0")}</div><div className="entry-info"><span className="platform-badge">{entry.raffle.platform === "EPIC" ? "EPIC GAMES" : "STEAM"}</span><h3>{entry.raffle.title}</h3><p>{entry.raffle.prize} · {new Date(entry.createdAt).toLocaleDateString("pt-BR")}</p></div><span className={`status-pill ${entry.status === "PAID" ? "status-paid" : "status-pending"}`}>{entry.status === "PAID" ? "Confirmado" : "Pagamento pendente"}</span>{entry.status === "PENDING" && entry.payment && <Link className="button button-primary" href={`/payment/${entry.payment.id}`}>Pagar agora</Link>}</article>)}</div> : <div className="empty-card"><h3>Seus números vão aparecer aqui</h3><p>Escolha um jogo e dê o primeiro passo.</p></div>}
    <div className="section-heading dashboard-heading"><div><p className="eyebrow">NOVAS CHANCES</p><h2>Jogos em sorteio</h2></div><Link href="/#sorteios" className="text-link">Ver todos →</Link></div>
    {open.length ? <div className="raffle-grid">{open.map((raffle) => <article key={raffle.id} className="mini-raffle"><span className="platform-badge">{raffle.platform === "EPIC" ? "EPIC GAMES" : "STEAM"}</span><span className="badge badge-live">● Em andamento</span><h3>{raffle.prize}</h3><p>{raffle.title}</p><Link className="text-link" href={`/sorteios/${raffle.id}`}>Escolher número →</Link></article>)}</div> : <div className="empty-card"><p>Não há jogos em sorteio agora.</p></div>}
  </main>;
}
