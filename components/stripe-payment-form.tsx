"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { loadStripe } from "@stripe/stripe-js";

const publishableKey = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
const stripePromise = publishableKey ? loadStripe(publishableKey) : null;

function PaymentForm({ paymentId }: { paymentId: string }) {
  const stripe = useStripe();
  const elements = useElements();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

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
    <PaymentElement />
    {error && <p className="form-error" role="alert">{error}</p>}
    <button className="button button-primary button-wide" type="submit" disabled={!stripe || busy}>
      {busy ? "Processando..." : "Continuar para pagar"}
    </button>
  </form>;
}

export function StripePaymentForm({ paymentId }: { paymentId: string }) {
  const [clientSecret, setClientSecret] = useState("");
  const [error, setError] = useState("");
  const [awaitingWebhook, setAwaitingWebhook] = useState(false);

  useEffect(() => {
    let active = true;
    fetch(`/api/payments/${encodeURIComponent(paymentId)}/status`, { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error ?? "Não foi possível carregar o formulário de pagamento.");
        if (result.status === "PENDING" && typeof result.clientSecret === "string") {
          if (active) setClientSecret(result.clientSecret);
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
  if (!clientSecret) return <p className="auth-muted" role="status">Carregando opções de pagamento seguras…</p>;

  return <Elements stripe={stripePromise} options={{ clientSecret }}>
    <PaymentForm paymentId={paymentId} />
  </Elements>;
}
