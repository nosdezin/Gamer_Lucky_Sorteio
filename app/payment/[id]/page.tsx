import Link from "next/link";
import Image from "next/image";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { RetryPaymentButton } from "@/components/retry-payment-button";
import { PaymentStatusWatcher } from "@/components/payment-status-watcher";
import { isLivePixCheckoutUrl } from "@/lib/payments";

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
    return <main className="payment-page wrap"><Link href="/dashboard" className="back-link">← Minha cartela</Link><section className="payment-card"><p className="eyebrow">CHECKOUT LIVEPIX</p><h1>Solicitação cancelada</h1><div className="notice-box"><p>Esta solicitação local foi cancelada e os números foram liberados.</p></div><Link className="button button-outline button-wide" href="/dashboard">Voltar ao painel</Link></section></main>;
  }
  const paymentGroups = Array.from(entries.reduce((groups, entry) => {
    const group = groups.get(entry.raffleId) ?? { title: entry.raffle.title, numbers: [] as number[] };
    group.numbers.push(entry.number);
    groups.set(entry.raffleId, group);
    return groups;
  }, new Map<string, { title: string; numbers: number[] }>()).values());
  const creationUncertain = Boolean(payment.providerId);

  return <main className="payment-page wrap">
    <Link href="/dashboard" className="back-link">← Minha cartela</Link>
    <section className="payment-card">
      <p className="eyebrow">CHECKOUT LIVEPIX</p>
      <h1>{payment.status === "FAILED" ? "Solicitação não concluída" : "Finalize sua participação"}</h1>
      <div className="payment-items">{paymentGroups.map((group) => <p className="auth-muted" key={group.title}>{group.title} · {group.numbers.map((number) => `#${String(number).padStart(2, "0")}`).join(", ")}</p>)}</div>
      {payment.status === "PENDING" && payment.provider === "LIVEPIX" &&
        isLivePixCheckoutUrl(payment.pixPayload) && payment.qrCodeDataUrl ? <>
        <div className="qr-box">
          <a href={payment.pixPayload} target="_blank" rel="noopener noreferrer" aria-label="Abrir checkout seguro do LivePix">
            <Image className="checkout-qr" src={payment.qrCodeDataUrl} alt="QR Code para abrir o checkout do LivePix" width={190} height={190} unoptimized />
          </a>
        </div>
        <p className="payment-amount">{(payment.amountCents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</p>
        <p className="auth-muted">Escaneie o QR Code ou abra o checkout seguro do LivePix. O checkout apresenta as opções de pagamento disponíveis para sua conta.</p>
        <a className="button button-primary button-wide" href={payment.pixPayload} target="_blank" rel="noopener noreferrer">Abrir checkout LivePix</a>
        <PaymentStatusWatcher paymentId={payment.id} />
      </> : payment.status === "PENDING" && creationUncertain ? <div className="notice-box">
        <strong>Estamos verificando a solicitação</strong>
        <p>Não é seguro criar outro checkout enquanto não soubermos se o provedor recebeu o anterior. Seus números continuam reservados; entre em contato com o suporte para reconciliação.</p>
      </div> : payment.status === "PENDING" ? <div className="notice-box">
        <strong>O checkout ainda não foi gerado</strong>
        <p>Seus números continuam reservados. Tente abrir o checkout novamente.</p>
        <RetryPaymentButton paymentId={payment.id} />
      </div> : <div className="notice-box"><p>Esta solicitação não foi concluída. Consulte o painel para verificar seus números.</p></div>}
      <Link className="button button-outline button-wide" href="/dashboard">Voltar ao painel</Link>
    </section>
  </main>;
}
