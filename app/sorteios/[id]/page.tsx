import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { RaffleEntry } from "@/components/raffle-entry";
import { RafflePlatformBadges } from "@/components/raffle-platform-badges";
import { expirePendingReservations } from "@/lib/reservations";
import { formatBrasiliaDateTime } from "@/lib/reservation-schedule";

export const dynamic = "force-dynamic";

export default async function RafflePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [initialRaffle, user] = await Promise.all([
    db.raffle.findUnique({ where: { id }, include: { entries: { select: { id: true, number: true, status: true, userId: true } } } }),
    getCurrentUser(),
  ]);
  if (!initialRaffle) notFound();
  let raffle = initialRaffle;
  if (user) {
    await expirePendingReservations(new Date(), { userId: user.id, raffleId: id });
    const refreshedRaffle = await db.raffle.findUnique({
      where: { id },
      include: { entries: { select: { id: true, number: true, status: true, userId: true } } },
    });
    if (!refreshedRaffle) notFound();
    raffle = refreshedRaffle;
  }
  const price = raffle.priceCents === 0 ? "Grátis" : (raffle.priceCents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const taken = new Set(raffle.entries.map((entry) => entry.number));
  const paidEntries = raffle.entries.filter((entry) => entry.status === "PAID");
  const userEntryCount = user ? raffle.entries.filter((entry) => entry.userId === user.id).length : 0;
  return <main className="detail-page wrap"><Link href="/" className="back-link">← Voltar aos jogos</Link><div className="detail-grid"><section className="detail-main"><div className="detail-cover">{raffle.imageAssetId || raffle.imageUrl ? <Image src={raffle.imageAssetId ? `/api/images/${raffle.imageAssetId}` : raffle.imageUrl!} alt="" fill unoptimized sizes="(max-width: 620px) 100vw, 60vw" /> : <span className="detail-placeholder">✦</span>}<span className={`badge ${raffle.status === "OPEN" ? "badge-live" : ""}`}>{raffle.status === "OPEN" ? "● Em andamento" : raffle.status === "CANCELLED" ? "Sorteio cancelado" : "Sorteio finalizado"}</span></div><div className="detail-description"><RafflePlatformBadges platforms={raffle.platforms} platform={raffle.platform} /><h1>{raffle.title}</h1><p>{raffle.description}</p>{raffle.endsAt && <p className="subtle-text">Encerra em {formatBrasiliaDateTime(new Date(raffle.endsAt))} (horário de Brasília)</p>}{raffle.status === "DRAWN" && <div className="winner-box"><span>NÚMERO SORTEADO</span><strong>#{String(raffle.winnerNumber).padStart(2, "0")}</strong>{raffle.winnerUserId && <p>Número escolhido por um participante.</p>}</div>}</div></section><aside className="detail-aside"><div className="aside-prize"><p className="eyebrow">JOGO EM DESTAQUE</p><h2>{raffle.prize}</h2><div className="aside-facts"><span>Participação<strong>{price}</strong></span><span>Players confirmados<strong>{paidEntries.length}</strong></span><span>Números livres<strong>{raffle.entryLimit - taken.size} de {raffle.entryLimit}</strong></span></div></div>{raffle.status === "OPEN" && (user ? user.role === "USER" ? <RaffleEntry raffleId={raffle.id} entryLimit={raffle.entryLimit} priceCents={raffle.priceCents} reservedNumbers={[...taken]} currentUserEntryCount={userEntryCount} /> : <p className="subtle-text">Acesse uma conta de participante para escolher seu número.</p> : <div className="login-prompt"><p>Entre para participar deste sorteio.</p><Link href="/login" className="button button-primary button-wide">Entrar para participar</Link></div>)}{raffle.status === "OPEN" && <p className="subtle-text center-text">O número será confirmado após o pagamento, quando aplicável.</p>}</aside></div><section className="picked-numbers"><div><p className="eyebrow">NÚMEROS CONFIRMADOS</p><h2>Escolha sua chance</h2></div><div className="picked-list">{paidEntries.length ? paidEntries.map((entry) => <span key={entry.id}>#{String(entry.number).padStart(2, "0")}</span>) : <p>Ainda não há números confirmados.</p>}</div><p className="subtle-text">Números pendentes de pagamento não são exibidos.</p></section>{taken.size > 0 && <span className="sr-only">{taken.size} números ocupados</span>}</main>;
}
