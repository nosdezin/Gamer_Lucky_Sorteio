import Link from "next/link";
import Image from "next/image";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { LogoutButton } from "@/components/logout-button";
import { RaffleCard } from "@/components/raffle-card";
import { EntryHistoryNumbers } from "@/components/entry-history-numbers";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role === "ADMIN") redirect("/admin");
  if (!user.profileCompleted) redirect("/perfil?onboarding=1");
  const entries = await db.entry.findMany({
    where: { userId: user.id },
    include: { raffle: true, payment: true, paymentBatch: true },
    orderBy: { createdAt: "desc" },
  });
  const groupedEntries = Array.from(entries.reduce((groups, entry) => {
    const group = groups.get(entry.raffleId) ?? { raffle: entry.raffle, entries: [] as typeof entries };
    group.entries.push(entry);
    groups.set(entry.raffleId, group);
    return groups;
  }, new Map<string, { raffle: (typeof entries)[number]["raffle"]; entries: typeof entries }>()).values());
  const [open, openCount] = await Promise.all([
    db.raffle.findMany({
      where: { status: "OPEN" },
      include: { entries: { where: { status: "PAID" }, select: { id: true } } },
      orderBy: { createdAt: "desc" },
      take: 6,
    }),
    db.raffle.count({ where: { status: "OPEN" } }),
  ]);
  return <main className="dashboard-page wrap"><div className="dashboard-top"><div><p className="eyebrow">SEU ESPAÇO</p><h1>Olá, {user.name.split(" ")[0]} <span>✦</span></h1><p>Acompanhe seus números e fique de olho nas próximas chances.</p></div><LogoutButton /></div>
    <div className="stat-grid"><article><span>Sorteios que participei</span><strong>{entries.length}</strong><small>inclui sorteios finalizados</small></article><article><span>Aguardando pagamento</span><strong>{entries.filter((entry) => entry.status === "PENDING").length}</strong><small>confirme para participar</small></article><article><span>Jogos em sorteio</span><strong>{openCount}</strong><small>novas chances para você</small></article></div>
    <div className="section-heading dashboard-heading"><div><p className="eyebrow">SUA JORNADA</p><h2>Sorteios que participei</h2><p className="dashboard-section-note">Seu histórico inclui sorteios em andamento e finalizados.</p></div></div>
    {groupedEntries.length ? <div className="entries-list">{groupedEntries.map((group) => {
      const raffle = group.raffle;
      const won = raffle.status === "DRAWN" && raffle.winnerUserId === user.id;
      const pendingPaymentIds = [...new Set(group.entries.flatMap((entry) => {
        if (entry.status !== "PENDING") return [];
        const paymentId = entry.paymentBatch?.id ?? entry.payment?.id;
        return paymentId ? [paymentId] : [];
      }))];
      return <article key={raffle.id} className="entry-history-card">
        <Link href={`/sorteios/${raffle.id}`} className="entry-history-link" aria-label={`Ver sorteio ${raffle.title}${won ? ", você venceu" : ""}`}>
          {raffle.imageAssetId || raffle.imageUrl ? <Image className="entry-raffle-image" src={raffle.imageAssetId ? `/api/images/${raffle.imageAssetId}` : raffle.imageUrl!} alt="" width={76} height={54} unoptimized /> : <span className="entry-raffle-image entry-raffle-placeholder" aria-hidden="true">✦</span>}
          <div className="entry-info"><span className="platform-badge">{raffle.platform === "EPIC" ? "EPIC GAMES" : "STEAM"}</span><h3>{raffle.title}</h3><p>{raffle.prize} · Participação desde {new Date(group.entries.at(-1)!.createdAt).toLocaleDateString("pt-BR")}</p></div>
          <div className="entry-history-status"><span className={`status-pill ${raffle.status === "DRAWN" ? "status-closed" : "status-live"}`}>{raffle.status === "DRAWN" ? "Finalizado" : "Em andamento"}</span>{won && <span className="status-pill winner-status">Você venceu!</span>}</div>
        </Link>
        <EntryHistoryNumbers numbers={group.entries.map((entry) => ({
          label: `#${String(entry.number).padStart(2, "0")} · ${entry.status === "PAID" ? "Pago" : (entry.paymentBatch?.status ?? entry.payment?.status) === "FAILED" ? "Não pago" : "Pendente"}`,
          paid: entry.status === "PAID",
        }))} />
        {pendingPaymentIds.map((paymentId) => <Link className="button button-primary entry-history-pay" href={`/payment/${paymentId}`} key={paymentId}>Pagar agora</Link>)}
      </article>;
    })}</div> : <div className="empty-card"><h3>Seus números vão aparecer aqui</h3><p>Escolha um jogo e dê o primeiro passo.</p></div>}
    <div className="section-heading dashboard-heading"><div><p className="eyebrow">NOVAS CHANCES</p><h2>Jogos em sorteio</h2></div>{openCount > 6 && <Link href="/sorteios" className="text-link">Ver todos ({openCount}) →</Link>}</div>
    {open.length ? <div className="raffle-grid">{open.map((raffle) => <RaffleCard key={raffle.id} raffle={raffle} />)}</div> : <div className="empty-card"><p>Não há jogos em sorteio agora.</p></div>}
  </main>;
}
