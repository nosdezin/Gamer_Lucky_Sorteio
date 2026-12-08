import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { RetryPaymentButton } from "@/components/retry-payment-button";
import { PaymentStatusWatcher } from "@/components/payment-status-watcher";
import { SyncPayPixPayment } from "@/components/syncpay-pix-payment";
import { isSyncPayCreationPending } from "@/lib/payments";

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
    return <main className="payment-page wrap"><Link href="/dashboard" className="back-link">← Minha cartela</Link><section className="payment-card"><p className="eyebrow">CHECKOUT PIX</p><h1>Solicitação cancelada</h1><div className="notice-box"><p>Esta solicitação foi cancelada e os números foram liberados.</p></div><Link className="button button-outline button-wide" href="/dashboard">Voltar ao painel</Link></section></main>;
  }
  const paymentGroups = Array.from(entries.reduce((groups, entry) => {
    const group = groups.get(entry.raffleId) ?? { title: entry.raffle.title, numbers: [] as number[] };
    group.numbers.push(entry.number);
    groups.set(entry.raffleId, group);
    return groups;
  }, new Map<string, { title: string; numbers: number[] }>()).values());
  const syncPayCreationPending = payment.provider === "SYNCPAY" && isSyncPayCreationPending(payment.providerId);
  const legacyExternalPayment = Boolean(payment.providerId) && payment.provider !== "SYNCPAY";

  return <main className="payment-page wrap">
    <Link href="/dashboard" className="back-link">← Minha cartela</Link>
    <section className="payment-card">
      <p className="eyebrow">CHECKOUT PIX</p>
      <h1>{payment.status === "FAILED" ? "Solicitação não concluída" : "Finalize sua participação"}</h1>
      <div className="payment-items">{paymentGroups.map((group) => <p className="auth-muted" key={group.title}>{group.title} · {group.numbers.map((number) => `#${String(number).padStart(2, "0")}`).join(", ")}</p>)}</div>
      {payment.status === "PENDING" && payment.provider === "SYNCPAY" && payment.providerId &&
        !isSyncPayCreationPending(payment.providerId) && payment.pixCode ? <>
        <p className="payment-amount">{(payment.amountCents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</p>
        <SyncPayPixPayment pixCode={payment.pixCode} />
        <PaymentStatusWatcher paymentId={payment.id} />
      </> : payment.status === "PENDING" && legacyExternalPayment ? <div className="notice-box">
        <strong>Pagamento legado em reconciliação</strong>
        <p>Esta cobrança foi iniciada por uma integração anterior. Seus números permanecem reservados; não crie outra cobrança. Contate o suporte para reconciliar o pagamento.</p>
      </div> : payment.status === "PENDING" && syncPayCreationPending ? <div className="notice-box">
        <strong>Confirmando a criação do Pix</strong>
        <p>Não tente gerar outra cobrança. A confirmação da SyncPay está sendo reconciliada.</p>
        <PaymentStatusWatcher paymentId={payment.id} />
      </div> : payment.status === "PENDING" ? <div className="notice-box">
        <strong>O formulário ainda não foi iniciado</strong>
        <p>Seus números continuam reservados. Tente abrir o checkout novamente.</p>
        <RetryPaymentButton paymentId={payment.id} />
      </div> : <div className="notice-box"><p>Esta solicitação não foi concluída. Consulte o painel para verificar seus números.</p></div>}
      <Link className="button button-outline button-wide" href="/dashboard">Voltar ao painel</Link>
    </section>
  </main>;
}
