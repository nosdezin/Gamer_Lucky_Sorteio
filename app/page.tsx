import Link from "next/link";
import { db } from "@/lib/db";
import { RaffleCard } from "@/components/raffle-card";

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
          <span className="hero-kicker"><span className="sparkle">✦</span> A sorte pode estar mais perto do que você imagina</span>
          <h1>Seu próximo<br />grande <span>momento.</span></h1>
          <p>Prêmios incríveis, números da sua escolha e uma experiência transparente do começo ao fim.</p>
          <div className="hero-actions"><Link href="#sorteios" className="button button-primary button-large">Explorar sorteios <span>→</span></Link><Link href="/register" className="button button-outline button-large">Criar minha conta</Link></div>
          <div className="hero-proof"><span className="proof-avatars">✦ ✿ ◈</span><span>Uma nova chance, a cada número.</span></div>
        </div>
        <div className="hero-art">
          <div className="hero-orbit orbit-one" /><div className="hero-orbit orbit-two" />
          <div className="hero-prize"><span className="prize-glow">✦</span><span className="prize-tag">SEU PRÓXIMO PRÊMIO</span><strong>?</strong><span>Quem sabe não é você?</span></div>
          <div className="floating-ticket ticket-a">✦ <span>Boa sorte!</span></div><div className="floating-ticket ticket-b">01 — 99</div>
          <span className="hero-spark spark-a">✳</span><span className="hero-spark spark-b">✦</span>
        </div>
      </section>
      <section className="trust-strip"><div className="wrap trust-items"><span>✦ <strong>Transparente</strong> em cada sorteio</span><span>◇ Pagamentos <strong>seguros</strong></span><span>♡ Sua escolha, <strong>sua chance</strong></span></div></section>
      <section id="sorteios" className="section wrap">
        <div className="section-heading"><div><p className="eyebrow">SUA PRÓXIMA CHANCE</p><h2>Sorteios <span>rolando agora</span></h2></div><Link href="/register" className="text-link">Ver como funciona <span>→</span></Link></div>
        {raffles.length ? <div className="raffle-grid">{raffles.map((raffle) => <RaffleCard key={raffle.id} raffle={raffle} />)}</div> : <div className="empty-card"><span>✦</span><h3>Novas chances estão chegando</h3><p>Nenhum sorteio aberto no momento. Volte em breve para escolher seu número.</p><Link className="button button-outline" href="/register">Criar minha conta</Link></div>}
      </section>
      <section className="how-section"><div className="wrap"><div className="section-heading"><div><p className="eyebrow">SIMPLES ASSIM</p><h2>Três passos. <span>Uma grande chance.</span></h2></div></div><div className="steps-grid"><article><span className="step-number">01</span><h3>Escolha seu sorteio</h3><p>Encontre um prêmio que combina com você.</p></article><article><span className="step-number">02</span><h3>Marque seu número</h3><p>Escolha o número da sorte que está com você.</p></article><article><span className="step-number">03</span><h3>Torça e acompanhe</h3><p>Acompanhe tudo pela sua conta, sem mistério.</p></article></div></div></section>
      <footer className="site-footer wrap"><Link href="/" className="brand"><span className="brand-mark">S</span> sorteio<span className="brand-dot">.</span></Link><span>Boa sorte começa com transparência.</span><Link href="/admin/login">Área administrativa</Link></footer>
    </main>
  );
}
