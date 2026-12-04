/** @jest-environment jsdom */
import { act, createElement } from "react";
import { createRoot, Root } from "react-dom/client";
import { DevelopmentNotice } from "@/components/development-notice";

describe("development notice", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    sessionStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it("shows the notice on entry and remembers dismissal for this browser session", async () => {
    await act(async () => root.render(createElement(DevelopmentNotice)));
    expect(container.textContent).toContain("Este site está em desenvolvimento e ele não foi usado ainda.");

    const close = container.querySelector("button");
    expect(close?.getAttribute("aria-label")).toBe("Fechar aviso de desenvolvimento");
    await act(async () => close?.click());
    expect(container.textContent).toBe("");
    expect(sessionStorage.getItem("gamer-lucky-development-notice-dismissed")).toBe("true");
  });

  it("stays hidden after dismissal until the browser session ends", async () => {
    sessionStorage.setItem("gamer-lucky-development-notice-dismissed", "true");
    await act(async () => root.render(createElement(DevelopmentNotice)));
    expect(container.textContent).toBe("");
  });
});
