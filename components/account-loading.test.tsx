/** @jest-environment jsdom */
import { act, createElement } from "react";
import { createRoot, Root } from "react-dom/client";
import { AuthForm } from "@/components/auth-form";
import { LogoutButton } from "@/components/logout-button";

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), refresh: jest.fn() }),
}));

describe("account transition loaders", () => {
  let container: HTMLDivElement;
  let root: Root;
  let originalFetch: typeof fetch;
  let fetchMock: jest.Mock;

  beforeEach(() => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    originalFetch = global.fetch;
    fetchMock = jest.fn(() => new Promise(() => {}));
    global.fetch = fetchMock;
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    global.fetch = originalFetch;
    container.remove();
  });

  it("shows a spinner while the login request is unresolved", async () => {
    await act(async () => {
      root.render(createElement(AuthForm, { mode: "login" }));
    });
    const form = container.querySelector("form");
    expect(form).not.toBeNull();

    await act(async () => {
      form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    const overlay = document.body.querySelector(".account-loading");
    expect(overlay?.querySelector(".loading-spinner")).not.toBeNull();
    expect(overlay?.textContent).toContain("Entrando");
    expect(container.querySelector(".account-loading")).toBeNull();
  });

  it("shows a spinner while the logout request is unresolved", async () => {
    await act(async () => {
      root.render(createElement(LogoutButton));
    });
    const button = container.querySelector("button");
    expect(button).not.toBeNull();

    await act(async () => {
      button!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    const overlay = document.body.querySelector(".account-loading");
    expect(overlay?.querySelector(".loading-spinner")).not.toBeNull();
    expect(overlay?.textContent).toContain("Saindo");
    expect(container.querySelector(".account-loading")).toBeNull();
  });
});
