import Link from "next/link";
import Image from "next/image";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function PaymentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const payment = await db.payment.findUnique({ where: { id }, include: { entry: { include: { user: true, raffle: true } } } });
  if (!payment || payment.entry.userId !== user.id) notFound();
  return <main className="payment-page wrap"><Link href="/dashboard" className="back-link">← Minha conta</Link><section className="payment-card"><p className="eyebrow">PAGAMENTO PIX</p><h1>{payment.status === "PAID" ? "Pagamento confirmado!" : payment.status === "FAILED" ? "Pagamento não concluído" : "Finalize sua participação"}</h1><p className="auth-muted">{payment.entry.raffle.title} · Número #{String(payment.entry.number).padStart(2, "0")}</p>{payment.status === "PENDING" && payment.qrCodeDataUrl ? <><div className="qr-box"><Image src={payment.qrCodeDataUrl} alt="QR Code Pix para pagamento" width={190} height={190} unoptimized /></div><p className="payment-amount">{(payment.amountCents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</p><label className="pix-copy">Pix copia e cola<textarea readOnly value={payment.pixPayload ?? ""} /></label><p className="subtle-text">A confirmação é feita pelo provedor após receber o pagamento.</p></> : payment.status === "PENDING" ? <div className="notice-box"><strong>Pagamento indisponível</strong><p>A integração com Sync Pay ainda não está configurada neste ambiente. Seu número não foi confirmado nem cobrado.</p></div> : <div className="notice-box"><p>{payment.status === "PAID" ? "Seu número está confirmado. Boa sorte!" : "Esta cobrança não foi aprovada. Consulte o painel para verificar o status."}</p></div>}<Link className="button button-outline button-wide" href="/dashboard">Voltar ao painel</Link></section></main>;
}
