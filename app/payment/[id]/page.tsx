import Link from "next/link";
import Image from "next/image";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { RetryPaymentButton } from "@/components/retry-payment-button";
import { PaymentStatusWatcher } from "@/components/payment-status-watcher";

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
    return <main className="payment-page wrap"><Link href="/dashboard" className="back-link">← Minha cartela</Link><section className="payment-card"><p className="eyebrow">PAGAMENTO PIX</p><h1>Pagamento não concluído</h1><div className="notice-box"><p>Esta cobrança expirou, foi recusada ou cancelada. Os números foram liberados. Volte ao painel para escolher outros números.</p></div><Link className="button button-outline button-wide" href="/dashboard">Voltar ao painel</Link></section></main>;
  }
  const paymentGroups = Array.from(entries.reduce((groups, entry) => {
    const group = groups.get(entry.raffleId) ?? { title: entry.raffle.title, numbers: [] as number[] };
    group.numbers.push(entry.number);
    groups.set(entry.raffleId, group);
    return groups;
  }, new Map<string, { title: string; numbers: number[] }>()).values());
  return <main className="payment-page wrap"><Link href="/dashboard" className="back-link">← Minha cartela</Link><section className="payment-card"><p className="eyebrow">PAGAMENTO PIX</p><h1>{payment.status === "FAILED" ? "Pagamento não concluído" : "Finalize sua participação"}</h1><div className="payment-items">{paymentGroups.map((group) => <p className="auth-muted" key={group.title}>{group.title} · {group.numbers.map((number) => `#${String(number).padStart(2, "0")}`).join(", ")}</p>)}</div>{payment.status === "PENDING" && payment.qrCodeDataUrl ? <><div className="qr-box"><Image src={payment.qrCodeDataUrl} alt="QR Code Pix para pagamento" width={190} height={190} unoptimized /></div><p className="payment-amount">{(payment.amountCents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</p><label className="pix-copy">Pix copia e cola<textarea readOnly value={payment.pixPayload ?? ""} /></label><PaymentStatusWatcher paymentId={payment.id} /></> : payment.status === "PENDING" ? <div className="notice-box"><strong>O Pix ainda não foi gerado</strong><p>Seus números estão reservados. Tente gerar a cobrança novamente; uma repetição segura reutiliza a mesma Order no Mercado Pago.</p><RetryPaymentButton paymentId={payment.id} /></div> : <div className="notice-box"><p>Esta cobrança expirou ou não foi aprovada. Consulte o painel para verificar o status.</p></div>}<Link className="button button-outline button-wide" href="/dashboard">Voltar ao painel</Link></section></main>;
}
