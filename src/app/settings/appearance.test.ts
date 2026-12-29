import { afterEach, expect, it, vi } from "vitest";
import { captureReadingPositions, darkQuery, observeTheme } from "./appearance";

afterEach(() => {
  vi.unstubAllGlobals();
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

it("only follows live OS changes while in system mode and removes its subscription", () => {
  const media = Object.assign(new EventTarget(), { matches: true });
  const query = vi.fn(() => media);
  vi.stubGlobal("matchMedia", query);
  const root = document.documentElement;
  const stop = observeTheme("system");
  expect(query).toHaveBeenCalledWith(darkQuery);
  expect(root.dataset.theme).toBe("dark");
  media.matches = false;
  media.dispatchEvent(new Event("change"));
  expect(root.dataset.theme).toBe("light");
  stop();
  const leave = observeTheme("dark");
  media.dispatchEvent(new Event("change"));
  expect(root.dataset.theme).toBe("dark");
  expect(query).toHaveBeenCalledOnce();
  leave();
});

it("keeps the chosen paper palette independent of the OS and the reading position", () => {
  const query = vi.fn();
  vi.stubGlobal("matchMedia", query);
  const pane = document.body.appendChild(document.createElement("div"));
  pane.className = "visual-markdown-editor";
  pane.scrollTop = 12500;
  const stop = observeTheme("paper");
  expect(document.documentElement.dataset.theme).toBe("paper");
  expect(query).not.toHaveBeenCalled();
  expect(pane.scrollTop).toBe(12500);
  stop();
});

it("preserves the first visible block per pane in logarithmic reads and skips the top", () => {
  const reads = vi.fn();
  function makePane(scroll: number) {
    const pane = document.body.appendChild(document.createElement("div"));
    pane.className = "visual-markdown-editor";
    pane.scrollTop = scroll;
    Object.defineProperty(pane, "clientHeight", { value: 600 });
    const body = pane.appendChild(document.createElement("div"));
    body.className = "ProseMirror";
    let height = 100;
    for (let i = 0; i < 1000; i++) {
      const block = body.appendChild(document.createElement("p"));
      block.getBoundingClientRect = () => {
        reads();
        const top = i * height - pane.scrollTop;
        return { top, bottom: top + height } as DOMRect;
      };
    }
    return {
      pane,
      reflow: () => {
        height = 120;
      },
    };
  }
  const panes = [makePane(0), makePane(45100), makePane(80550)];
  const restore = captureReadingPositions();
  for (const p of panes) p.reflow();
  restore();
  expect(panes.map(({ pane }) => pane.scrollTop)).toEqual([0, 54120, 96650]);
  expect(reads.mock.calls.length).toBeLessThan(28);
});
