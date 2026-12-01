"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export function PaymentStatusWatcher({ paymentId }: { paymentId: string }) {
  const router = useRouter();

  useEffect(() => {
    let active = true;
    let checking = false;
    const timer = window.setInterval(async () => {
      if (checking) return;
      checking = true;
      try {
        const response = await fetch(`/api/payments/${paymentId}/status`, { cache: "no-store" });
        if (!response.ok) return;
        const result: { status?: string } = await response.json();
        if (!active) return;
        if (result.status === "PAID") {
          window.clearInterval(timer);
          router.replace(`/dashboard?payment=${encodeURIComponent(paymentId)}`);
        } else if (result.status === "FAILED") {
          window.clearInterval(timer);
          router.refresh();
        }
      } catch {
        return;
      } finally {
        checking = false;
      }
    }, 15_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [paymentId, router]);

  return <p className="subtle-text" role="status">Aguardando confirmação do LivePix. Esta página atualizará seu painel quando o pagamento for validado pelo servidor.</p>;
}
