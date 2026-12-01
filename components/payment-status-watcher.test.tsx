/** @jest-environment jsdom */
import { act, createElement } from "react";
import { createRoot, Root } from "react-dom/client";
import { PaymentStatusWatcher } from "@/components/payment-status-watcher";

jest.mock("next/navigation", () => {
  const router = { replace: jest.fn(), refresh: jest.fn() };
  return { useRouter: () => router, __router: router };
});

const mockRouter = jest.requireMock("next/navigation").__router as {
  replace: jest.Mock;
  refresh: jest.Mock;
};

describe("payment status watcher", () => {
  let container: HTMLDivElement;
  let root: Root;
  let originalFetch: typeof fetch;

  beforeEach(() => {
    jest.useFakeTimers();
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    originalFetch = global.fetch;
    mockRouter.replace.mockReset();
    mockRouter.refresh.mockReset();
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    global.fetch = originalFetch;
    container.remove();
    jest.useRealTimers();
  });

  it("redirects to the dashboard only after the server reports PAID", async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ status: "PAID" }),
    }) as jest.Mock as typeof fetch;

    await act(async () => {
      root.render(createElement(PaymentStatusWatcher, { paymentId: "payment-123" }));
    });
    await act(async () => {
      jest.advanceTimersByTime(15_000);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockRouter.replace).toHaveBeenCalledWith("/dashboard?payment=payment-123");
    expect(global.fetch).toHaveBeenCalledWith("/api/payments/payment-123/status", { cache: "no-store" });
  });
});
