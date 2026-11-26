import Link from "next/link";
import Image from "next/image";

export function RaffleCard({ raffle }: { raffle: { id: string; title: string; prize: string; imageUrl: string | null; priceCents: number; entryLimit: number; entries: { id: string }[] } }) {
  const price = raffle.priceCents === 0 ? "Grátis" : (raffle.priceCents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  return (
    <article className="raffle-card">
      <Link href={`/sorteios/${raffle.id}`} className="raffle-image">
        {raffle.imageUrl ? <Image src={raffle.imageUrl} alt="" fill unoptimized sizes="(max-width: 620px) 100vw, 33vw" /> : <span className="image-placeholder">✦</span>}
        <span className="badge badge-live">● Em andamento</span>
      </Link>
      <div className="raffle-card-content">
        <p className="eyebrow">PRÊMIO</p>
        <h3>{raffle.prize}</h3>
        <p className="raffle-card-title">{raffle.title}</p>
        <div className="raffle-card-meta"><span>{raffle.entries.length}/{raffle.entryLimit} números</span><strong>{price} <small>/ número</small></strong></div>
        <Link className="button button-primary button-wide" href={`/sorteios/${raffle.id}`}>Ver sorteio <span aria-hidden>→</span></Link>
      </div>
    </article>
  );
}
