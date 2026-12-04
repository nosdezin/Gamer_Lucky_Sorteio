/** @jest-environment jsdom */
import { act, createElement } from "react";
import { createRoot, Root } from "react-dom/client";

jest.mock("next/navigation", () => {
  const router = { refresh: jest.fn(), push: jest.fn() };
  return { useRouter: () => router, __router: router };
});

jest.mock("@/components/loading-overlay", () => ({
  LoadingOverlay: () => createElement("div", { role: "status" }, "Loading"),
}));

import { PendingPaymentsActions } from "@/components/pending-payments-actions";

describe("pending payment cancellation confirmation", () => {
  let container: HTMLDivElement;
  let root: Root;
  let originalFetch: typeof fetch;

  beforeEach(() => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    originalFetch = global.fetch;
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ cancelledEntries: 2, confirmedEntries: 0 }),
    }) as jest.Mock as typeof fetch;
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    global.fetch = originalFetch;
    container.remove();
  });

  async function renderActions() {
    await act(async () => root.render(createElement(PendingPaymentsActions, {
      raffleId: "raffle-test",
      entryCount: 2,
      totalCents: 500,
      canCancel: true,
      paymentDeadline: null,
    })));
  }

  it("does not submit until the user confirms; choosing no keeps the payment request untouched", async () => {
    await renderActions();
    await act(async () => {
      [...container.querySelectorAll("button")].find((button) => button.textContent === "Cancelar reservas")?.click();
    });
    expect(container.querySelector('[role="alertdialog"][aria-modal="true"]')).not.toBeNull();
    expect(container.textContent).toContain("Serão canceladas as solicitações de pagamento de 2 números");
    expect(global.fetch).not.toHaveBeenCalled();

    await act(async () => {
      [...container.querySelectorAll("button")].find((button) => button.textContent === "Não, manter")?.click();
    });
    expect(container.querySelector('[role="alertdialog"]')).toBeNull();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("submits cancellation only after explicit confirmation", async () => {
    await renderActions();
    await act(async () => {
      [...container.querySelectorAll("button")].find((button) => button.textContent === "Cancelar reservas")?.click();
    });
    await act(async () => {
      [...container.querySelectorAll("button")].find((button) => button.textContent === "Sim, cancelar")?.click();
    });

    expect(global.fetch).toHaveBeenCalledWith("/api/payments/pending/cancel-all", expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ raffleId: "raffle-test" }),
    }));
  });
});
