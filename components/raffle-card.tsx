import Link from "next/link";
import Image from "next/image";
import { RafflePlatformBadges } from "@/components/raffle-platform-badges";

export function RaffleCard({ raffle }: { raffle: { id: string; title: string; prize: string; platform: string; platforms?: string; imageUrl: string | null; imageAssetId: string | null; priceCents: number; entryLimit: number; entries: { id: string }[] } }) {
  const price = raffle.priceCents === 0 ? "Grátis" : (raffle.priceCents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  return (
    <article className="raffle-card">
      <Link href={`/sorteios/${raffle.id}`} className="raffle-image">
        {raffle.imageAssetId || raffle.imageUrl ? <Image src={raffle.imageAssetId ? `/api/images/${raffle.imageAssetId}` : raffle.imageUrl!} alt="" fill unoptimized sizes="(max-width: 620px) 100vw, 33vw" /> : <span className="image-placeholder">✦</span>}
        <span className="badge badge-live">● Em andamento</span>
      </Link>
      <div className="raffle-card-content">
        <RafflePlatformBadges platforms={raffle.platforms} platform={raffle.platform} />
        <p className="eyebrow game-eyebrow">CHAVE DE JOGO</p>
        <h3 title={raffle.prize}>{raffle.prize}</h3>
        <p className="raffle-card-title" title={raffle.title}>{raffle.title}</p>
        <div className="raffle-card-meta"><span>{raffle.entries.length}/{raffle.entryLimit} números</span><strong>{price} <small>/ número</small></strong></div>
        <Link className="button button-primary button-wide" href={`/sorteios/${raffle.id}`}>Ver sorteio <span aria-hidden>→</span></Link>
      </div>
    </article>
  );
}
