import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { RetryPaymentButton } from "@/components/retry-payment-button";
import { PaymentStatusWatcher } from "@/components/payment-status-watcher";
import { StripePaymentForm } from "@/components/stripe-payment-form";
import { isStripeCreationPending } from "@/lib/payments";

export const dynamic = "force-dynamic";

export default async function PaymentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const payment = await db.payment.findUnique({
    where: { id },
    include: { entries: { include: { raffle: true } }, entry: { include: { raffle: true } } },
  });
  if (!payment) notFound();
  if (payment.status === "PAID") redirect(`/dashboard?payment=${encodeURIComponent(payment.id)}`);
  const entries = payment.entries.length ? payment.entries : payment.entry ? [payment.entry] : [];
  if ((payment.userId && payment.userId !== user.id) ||
      entries.some((entry) => entry.userId !== user.id) ||
      (!entries.length && payment.userId !== user.id)) notFound();
  if (!entries.length) {
    if (payment.status !== "FAILED" || payment.userId !== user.id) notFound();
    return <main className="payment-page wrap"><Link href="/dashboard" className="back-link">← Minha cartela</Link><section className="payment-card"><p className="eyebrow">CHECKOUT STRIPE</p><h1>Solicitação cancelada</h1><div className="notice-box"><p>Esta solicitação foi cancelada e os números foram liberados.</p></div><Link className="button button-outline button-wide" href="/dashboard">Voltar ao painel</Link></section></main>;
  }
  const paymentGroups = Array.from(entries.reduce((groups, entry) => {
    const group = groups.get(entry.raffleId) ?? { title: entry.raffle.title, numbers: [] as number[] };
    group.numbers.push(entry.number);
    groups.set(entry.raffleId, group);
    return groups;
  }, new Map<string, { title: string; numbers: number[] }>()).values());
  const stripeIntentReady = payment.provider === "STRIPE" && Boolean(payment.providerId) &&
    !isStripeCreationPending(payment.providerId);
  const legacyExternalPayment = Boolean(payment.providerId) && payment.provider !== "STRIPE";

  return <main className="payment-page wrap">
    <Link href="/dashboard" className="back-link">← Minha cartela</Link>
    <section className="payment-card">
      <p className="eyebrow">CHECKOUT STRIPE</p>
      <h1>{payment.status === "FAILED" ? "Solicitação não concluída" : "Finalize sua participação"}</h1>
      <div className="payment-items">{paymentGroups.map((group) => <p className="auth-muted" key={group.title}>{group.title} · {group.numbers.map((number) => `#${String(number).padStart(2, "0")}`).join(", ")}</p>)}</div>
      {payment.status === "PENDING" && stripeIntentReady ? <>
        <p className="payment-amount">{(payment.amountCents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</p>
        <p className="auth-muted">Escolha cartão ou Pix no formulário seguro da Stripe. Os dados do cartão são enviados diretamente à Stripe.</p>
        <StripePaymentForm paymentId={payment.id} />
        <PaymentStatusWatcher paymentId={payment.id} />
      </> : payment.status === "PENDING" && legacyExternalPayment ? <div className="notice-box">
        <strong>Pagamento legado em reconciliação</strong>
        <p>Esta cobrança foi iniciada por uma integração anterior à Stripe. Seus números permanecem reservados; não crie outra cobrança. Verifique a cobrança antiga antes da migração.</p>
      </div> : payment.status === "PENDING" ? <div className="notice-box">
        <strong>O formulário ainda não foi iniciado</strong>
        <p>Seus números continuam reservados. Tente abrir o checkout novamente.</p>
        <RetryPaymentButton paymentId={payment.id} />
      </div> : <div className="notice-box"><p>Esta solicitação não foi concluída. Consulte o painel para verificar seus números.</p></div>}
      <Link className="button button-outline button-wide" href="/dashboard">Voltar ao painel</Link>
    </section>
  </main>;
}
