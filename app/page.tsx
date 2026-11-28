import Link from "next/link";
import { db } from "@/lib/db";
import { RaffleCard } from "@/components/raffle-card";
import { BrandLogo } from "@/components/brand-logo";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const raffles = await db.raffle.findMany({
    where: { status: "OPEN" },
    include: { entries: { where: { status: "PAID" }, select: { id: true } } },
    orderBy: { createdAt: "desc" },
    take: 6,
  });
  return (
    <main>
      <section className="hero wrap">
        <div className="hero-copy">
          <span className="hero-kicker"><span className="sparkle">✦</span> SUA PRÓXIMA FASE COMEÇA AQUI</span>
          <h1>Desbloqueie<br />seu próximo <span>jogo.</span></h1>
          <p>Concorra a chaves Steam e Epic. Escolha seu número da sorte, desbloqueie novas aventuras e acompanhe cada etapa.</p>
          <div className="hero-actions"><Link href="#sorteios" className="button button-primary button-large">Explorar jogos <span>→</span></Link><Link href="/register" className="button button-outline button-large">Criar minha conta</Link></div>
          <div className="hero-proof"><span className="proof-avatars">✦ ✿ ◈</span><span>Mais jogos. Mais chances. GG!</span></div>
        </div>
        <div className="hero-art">
          <div className="hero-orbit orbit-one" /><div className="hero-orbit orbit-two" />
          <div className="hero-prize"><span className="prize-glow">✦</span><span className="prize-tag">SUA PRÓXIMA CHAVE</span><strong>GG</strong><span>Uma nova aventura te espera</span></div>
          <div className="floating-ticket ticket-a">STEAM <span>✦ EPIC</span></div>
          <span className="hero-spark spark-a">✳</span><span className="hero-spark spark-b">✦</span>
        </div>
      </section>
      <section className="trust-strip"><div className="wrap trust-items"><span>✦ Chaves <strong>Steam & Epic</strong></span><span>◇ Participação <strong>transparente</strong></span><span>♡ Escolha seu <strong>número da sorte</strong></span></div></section>
      <section id="sorteios" className="section wrap">
        <div className="section-heading"><div><p className="eyebrow">ESCOLHA SUA PRÓXIMA AVENTURA</p><h2>Chaves de jogos <span>em destaque</span></h2></div></div>
        {raffles.length ? <div className="raffle-grid">{raffles.map((raffle) => <RaffleCard key={raffle.id} raffle={raffle} />)}</div> : <div className="empty-card"><span>✦</span><h3>Novas chaves a caminho</h3><p>Estamos preparando os próximos jogos. Volte em breve para descobrir a próxima aventura.</p><Link className="button button-outline" href="/register">Criar minha conta</Link></div>}
      </section>
      <section className="how-section"><div className="wrap"><div className="section-heading"><div><p className="eyebrow">PRONTO, PLAYER ONE?</p><h2>Três passos. <span>Uma nova aventura.</span></h2></div></div><div className="steps-grid"><article><span className="step-number">01</span><h3>Escolha seu jogo</h3><p>Descubra chaves Steam e Epic que estão no seu radar.</p></article><article><span className="step-number">02</span><h3>Escolha seu número</h3><p>Marque seu número da sorte e confirme a participação.</p></article><article><span className="step-number">03</span><h3>Resgate sua próxima fase</h3><p>Acompanhe o resultado e fique pronto para jogar.</p></article></div></div></section>
      <footer className="site-footer wrap"><Link href="/" className="brand" aria-label="Gamer Lucky — início"><BrandLogo /></Link><span>Chaves de jogos. Chances reais. Boa sorte, player.</span></footer>
    </main>
  );
}
