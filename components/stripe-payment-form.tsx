"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { loadStripe } from "@stripe/stripe-js";
import { LoadingOverlay } from "@/components/loading-overlay";

const publishableKey = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
const stripePromise = publishableKey ? loadStripe(publishableKey) : null;

function PaymentForm({ paymentId, pixAvailable }: { paymentId: string; pixAvailable: boolean | null }) {
  const stripe = useStripe();
  const elements = useElements();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [elementsReady, setElementsReady] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!stripe || !elements || busy) return;
    setBusy(true);
    setError("");
    const result = await stripe.confirmPayment({
      elements,
      confirmParams: {
        return_url: `${window.location.origin}/payment/${encodeURIComponent(paymentId)}`,
      },
      redirect: "if_required",
    });
    if (result.error) {
      setError(result.error.message ?? "Não foi possível iniciar o pagamento.");
      setBusy(false);
      return;
    }
    router.refresh();
    setBusy(false);
  }

  return <form onSubmit={submit} className="stripe-payment-form">
    {!elementsReady && <LoadingOverlay label="Carregando opções de pagamento..." />}
    <section className="payment-methods-panel" aria-label="Métodos de pagamento">
      <div className="payment-methods-heading">
        <span className="eyebrow">MÉTODO DE PAGAMENTO</span>
        <p>Cartão ou Pix, conforme disponibilidade da sua conta Stripe.</p>
      </div>
      <div className={elementsReady ? "" : "payment-elements-hidden"}>
        <PaymentElement
          options={{ layout: "tabs", paymentMethodOrder: ["pix", "card"] }}
          onReady={() => setElementsReady(true)}
        />
      </div>
    </section>
    {pixAvailable === false && <div className="notice-box" role="status">
      <strong>Pix não disponível nesta cobrança</strong>
      <p>A Stripe não incluiu Pix como opção elegível. Confira a ativação do Pix no Dashboard, a elegibilidade da conta e gere uma nova cobrança após a ativação. Cartão continua disponível.</p>
    </div>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="payment-submit-panel">
      <button className="button button-primary button-wide" type="submit" disabled={!stripe || busy || !elementsReady}>
        {busy ? "Processando..." : "Continuar para pagar"}
      </button>
      {busy && <p className="payment-inline-status" role="status" aria-live="polite">Preparando confirmação segura...</p>}
    </div>
  </form>;
}

export function StripePaymentForm({ paymentId }: { paymentId: string }) {
  const [clientSecret, setClientSecret] = useState("");
  const [pixAvailable, setPixAvailable] = useState<boolean | null>(null);
  const [error, setError] = useState("");
  const [awaitingWebhook, setAwaitingWebhook] = useState(false);

  useEffect(() => {
    let active = true;
    fetch(`/api/payments/${encodeURIComponent(paymentId)}/status`, { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error ?? "Não foi possível carregar o formulário de pagamento.");
        if (result.status === "PENDING" && typeof result.clientSecret === "string") {
          if (active) {
            setClientSecret(result.clientSecret);
            if (Array.isArray(result.paymentMethodTypes)) {
              setPixAvailable(result.paymentMethodTypes.includes("pix"));
            }
          }
        } else if (active) {
          setAwaitingWebhook(true);
        }
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : "Não foi possível carregar o formulário de pagamento.");
      });
    return () => { active = false; };
  }, [paymentId]);

  if (!publishableKey || !stripePromise) {
    return <div className="notice-box"><p>Pagamento Stripe indisponível: configure `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` e faça um novo deploy.</p></div>;
  }
  if (error) return <p className="form-error" role="alert">{error}</p>;
  if (awaitingWebhook) {
    return <div className="notice-box" role="status">
      <strong>Aguardando confirmação segura</strong>
      <p>Não faça outro pagamento. A Stripe está processando a cobrança; o painel será atualizado após a validação do webhook.</p>
    </div>;
  }
  if (!clientSecret) return <LoadingOverlay label="Carregando opções de pagamento seguras..." />;

  return <Elements stripe={stripePromise} options={{ clientSecret }}>
    <PaymentForm paymentId={paymentId} pixAvailable={pixAvailable} />
  </Elements>;
}
