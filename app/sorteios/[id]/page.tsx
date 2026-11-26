import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { RaffleEntry } from "@/components/raffle-entry";

export const dynamic = "force-dynamic";

export default async function RafflePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [raffle, user] = await Promise.all([
    db.raffle.findUnique({ where: { id }, include: { entries: { select: { id: true, number: true, status: true } } } }),
    getCurrentUser(),
  ]);
  if (!raffle) notFound();
  const price = raffle.priceCents === 0 ? "Grátis" : (raffle.priceCents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const taken = new Set(raffle.entries.map((entry) => entry.number));
  const paidEntries = raffle.entries.filter((entry) => entry.status === "PAID");
  return <main className="detail-page wrap"><Link href="/" className="back-link">← Voltar aos sorteios</Link><div className="detail-grid"><section className="detail-main"><div className="detail-cover">{raffle.imageUrl ? <Image src={raffle.imageUrl} alt="" fill unoptimized sizes="(max-width: 620px) 100vw, 60vw" /> : <span className="detail-placeholder">✦</span>}<span className={`badge ${raffle.status === "OPEN" ? "badge-live" : ""}`}>{raffle.status === "OPEN" ? "● Em andamento" : "Sorteio finalizado"}</span></div><div className="detail-description"><p className="eyebrow">CONHEÇA O SORTEIO</p><h1>{raffle.title}</h1><p>{raffle.description}</p>{raffle.status === "DRAWN" && <div className="winner-box"><span>NÚMERO SORTEADO</span><strong>#{String(raffle.winnerNumber).padStart(2, "0")}</strong><p>{raffle.winnerUserId ? "Número escolhido por um participante." : "Este número não foi escolhido por nenhum participante."}</p></div>}</div></section><aside className="detail-aside"><div className="aside-prize"><p className="eyebrow">PRÊMIO</p><h2>{raffle.prize}</h2><div className="aside-facts"><span>Valor por número<strong>{price}</strong></span><span>Participantes<strong>{paidEntries.length}</strong></span><span>Números disponíveis<strong>{raffle.entryLimit - taken.size} de {raffle.entryLimit}</strong></span></div></div>{raffle.status === "OPEN" && (user ? user.role === "USER" ? <RaffleEntry raffleId={raffle.id} entryLimit={raffle.entryLimit} priceCents={raffle.priceCents} reservedNumbers={[...taken]} /> : <p className="subtle-text">Entre com uma conta de participante para escolher seu número.</p> : <div className="login-prompt"><p>Para participar, entre ou crie sua conta.</p><Link href="/login" className="button button-primary button-wide">Entrar para participar</Link></div>)}<p className="subtle-text center-text">Participações confirmadas após aprovação do pagamento.</p></aside></div><section className="picked-numbers"><div><p className="eyebrow">NÚMEROS CONFIRMADOS</p><h2>Uma chance por número</h2></div><div className="picked-list">{paidEntries.length ? paidEntries.map((entry) => <span key={entry.id}>#{String(entry.number).padStart(2, "0")}</span>) : <p>Ainda não há números confirmados.</p>}</div><p className="subtle-text">Números pendentes de pagamento não são exibidos.</p></section>{taken.size > 0 && <span className="sr-only">{taken.size} números ocupados</span>}</main>;
}
