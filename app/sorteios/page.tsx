import Link from "next/link";
import { db } from "@/lib/db";
import { RaffleCard } from "@/components/raffle-card";

export const dynamic = "force-dynamic";

export default async function AllRafflesPage() {
  const raffles = await db.raffle.findMany({
    where: { status: "OPEN" },
    include: { entries: { where: { status: "PAID" }, select: { id: true } } },
    orderBy: { createdAt: "desc" },
  });

  return (
    <main className="dashboard-page wrap">
      <Link href="/dashboard" className="back-link">← Minha cartela</Link>
      <div className="section-heading">
        <div><p className="eyebrow">TODAS AS CHANCES</p><h1 className="all-raffles-title">Sorteios em andamento</h1></div>
        <span className="subtle-text">{raffles.length} {raffles.length === 1 ? "sorteio" : "sorteios"}</span>
      </div>
      {raffles.length ? <div className="raffle-grid">{raffles.map((raffle) => <RaffleCard key={raffle.id} raffle={raffle} />)}</div> : <div className="empty-card"><h2>Novas chaves a caminho</h2><p>No momento não há sorteios abertos.</p><Link className="button button-outline" href="/">Voltar ao início</Link></div>}
    </main>
  );
}
