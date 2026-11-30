import Link from "next/link";
import Image from "next/image";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { RetryPaymentButton } from "@/components/retry-payment-button";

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
  const entries = payment.entries.length ? payment.entries : payment.entry ? [payment.entry] : [];
  if (!entries.length || entries.some((entry) => entry.userId !== user.id)) notFound();
  const raffle = entries[0].raffle;
  const numbers = entries.map((entry) => `#${String(entry.number).padStart(2, "0")}`).join(", ");
  return <main className="payment-page wrap"><Link href="/dashboard" className="back-link">← Minha cartela</Link><section className="payment-card"><p className="eyebrow">PAGAMENTO PIX</p><h1>{payment.status === "PAID" ? "Pagamento confirmado!" : payment.status === "FAILED" ? "Pagamento não concluído" : "Finalize sua participação"}</h1><p className="auth-muted">{raffle.title} · {numbers}</p>{payment.status === "PENDING" && payment.qrCodeDataUrl ? <><div className="qr-box"><Image src={payment.qrCodeDataUrl} alt="QR Code Pix para pagamento" width={190} height={190} unoptimized /></div><p className="payment-amount">{(payment.amountCents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</p><label className="pix-copy">Pix copia e cola<textarea readOnly value={payment.pixPayload ?? ""} /></label><p className="subtle-text">A confirmação será atualizada após a validação do pagamento pelo Mercado Pago.</p></> : payment.status === "PENDING" ? <div className="notice-box"><strong>O Pix ainda não foi gerado</strong><p>Seus números estão reservados. Tente gerar a cobrança novamente; uma repetição segura reutiliza a mesma Order no Mercado Pago.</p><RetryPaymentButton paymentId={payment.id} /></div> : <div className="notice-box"><p>{payment.status === "PAID" ? "Seus números estão confirmados. Boa sorte!" : "Esta cobrança expirou ou não foi aprovada. Consulte o painel para verificar o status."}</p></div>}<Link className="button button-outline button-wide" href="/dashboard">Voltar ao painel</Link></section></main>;
}
