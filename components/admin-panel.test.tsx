/** @jest-environment jsdom */
import { act, createElement } from "react";
import { createRoot, Root } from "react-dom/client";

jest.mock("next/navigation", () => {
  const router = { refresh: jest.fn() };
  return { useRouter: () => router, __router: router };
});

import { AdminPanel } from "@/components/admin-panel";
const mockRefresh = (jest.requireMock("next/navigation").__router as { refresh: jest.Mock }).refresh;

const raffles = [{
  id: "raffle-id",
  title: "Featured game",
  prize: "A game",
  description: "A prize description",
  imageUrl: null,
  imageAssetId: null,
  platform: "STEAM",
  platforms: '["STEAM","EPIC"]',
  priceCents: 500,
  entryLimit: 20,
  status: "OPEN" as const,
  winnerNumber: null,
  paidCount: 0,
  pendingCount: 0,
  winner: null,
  entries: [],
}];

describe("admin raffle action loading states", () => {
  let container: HTMLDivElement;
  let root: Root;
  let originalFetch: typeof fetch;
  let resolveFetch: ((response: Response) => void) | undefined;

  beforeEach(() => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    originalFetch = global.fetch;
    resolveFetch = undefined;
    global.fetch = jest.fn(() => new Promise<Response>((resolve) => {
      resolveFetch = resolve;
    })) as jest.Mock as typeof fetch;
    mockRefresh.mockReset();
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    global.fetch = originalFetch;
    container.remove();
  });

  it("keeps a loading overlay visible and prevents duplicate draws until the request finishes", async () => {
    await act(async () => {
      root.render(createElement(AdminPanel, { raffles }));
    });

    const drawButton = [...container.querySelectorAll("button")].find((button) => button.textContent?.includes("Sortear um número"));
    expect(drawButton).toBeDefined();
    await act(async () => {
      drawButton!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(document.body.querySelector(".account-loading")?.textContent).toContain("Sorteando número");
    expect(drawButton!.disabled).toBe(true);

    await act(async () => {
      resolveFetch?.({ ok: true, json: async () => ({ number: 4 }) } as Response);
    });

    expect(document.body.querySelector(".account-loading")).toBeNull();
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it("shows a loading overlay while creating a raffle and clears it when the response arrives", async () => {
    await act(async () => {
      root.render(createElement(AdminPanel, { raffles }));
    });
    const form = container.querySelector("form.raffle-form") as HTMLFormElement | null;
    expect(form).not.toBeNull();
    for (const [name, value] of Object.entries({
      title: "New raffle",
      prize: "A game",
      description: "A clear game description",
      price: "5",
      entryLimit: "20",
    })) {
      const input = form!.elements.namedItem(name) as HTMLInputElement | HTMLTextAreaElement;
      input.value = value;
    }
    const epicPlatform = [...form!.querySelectorAll<HTMLInputElement>(".platform-option input")]
      .find((input) => input.parentElement?.textContent?.includes("Epic Games"));
    expect(epicPlatform).toBeDefined();
    await act(async () => epicPlatform!.click());

    await act(async () => {
      form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    const requestBody = (global.fetch as jest.Mock).mock.calls[0][1].body as FormData;
    expect(JSON.parse(String(requestBody.get("platforms")))).toEqual(["STEAM", "EPIC"]);
    expect(document.body.querySelector(".account-loading")?.textContent).toContain("Criando sorteio");
    expect((form!.querySelector('button[type="submit"]') as HTMLButtonElement)?.disabled).toBe(true);

    await act(async () => {
      resolveFetch?.({ ok: true, json: async () => ({ id: "created" }) } as Response);
    });

    expect(document.body.querySelector(".account-loading")).toBeNull();
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it("uses an accessible confirmation dialog before cancelling a raffle", async () => {
    await act(async () => {
      root.render(createElement(AdminPanel, { raffles }));
    });
    const cancelButton = [...container.querySelectorAll("button")]
      .find((button) => button.textContent?.includes("Cancelar sorteio"));
    expect(cancelButton).toBeDefined();

    await act(async () => cancelButton!.click());
    expect(container.querySelector('[role="alertdialog"][aria-modal="true"]')).not.toBeNull();
    expect(container.textContent).toContain("Esta ação não pode ser desfeita");

    const confirmButton = [...container.querySelectorAll("button")]
      .find((button) => button.textContent?.includes("Confirmar cancelamento"));
    await act(async () => confirmButton!.click());
    expect((global.fetch as jest.Mock).mock.calls[0][0]).toBe("/api/admin/raffles/raffle-id");
    await act(async () => {
      resolveFetch?.({ ok: true, json: async () => ({ ok: true }) } as Response);
    });

    expect(container.querySelector('[role="alertdialog"]')).toBeNull();
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });
});
