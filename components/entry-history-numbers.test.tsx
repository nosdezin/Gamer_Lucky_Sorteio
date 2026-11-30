/** @jest-environment jsdom */
import { act, createElement } from "react";
import { createRoot, Root } from "react-dom/client";
import { EntryHistoryNumbers } from "@/components/entry-history-numbers";

describe("entry history number list", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it("shows all numbers without an expansion control when there are ten or fewer", async () => {
    await act(async () => {
      root.render(createElement(EntryHistoryNumbers, {
        numbers: Array.from({ length: 10 }, (_, index) => ({ label: `#${index + 1}`, paid: true })),
      }));
    });

    expect(container.querySelectorAll(".entry-history-numbers > span")).toHaveLength(10);
    expect(container.querySelector("button")).toBeNull();
  });

  it("shows ten numbers initially and lets keyboard/touch users expand the rest", async () => {
    await act(async () => {
      root.render(createElement(EntryHistoryNumbers, {
        numbers: Array.from({ length: 12 }, (_, index) => ({ label: `#${index + 1}`, paid: true })),
      }));
    });

    const button = container.querySelector("button");
    expect(button?.textContent).toBe("… (+2)");
    expect(container.querySelectorAll(".entry-history-extra[aria-hidden='true']")).toHaveLength(2);

    await act(async () => {
      button!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(button?.getAttribute("aria-expanded")).toBe("true");
    expect(container.querySelectorAll(".entry-history-extra[aria-hidden='false']")).toHaveLength(2);
  });
});
