import type { EditorView } from "@milkdown/kit/prose/view";
import { expect, it, vi } from "vitest";
import { bindSelectionToolbar } from "./selectionToolbar";
import { installCodeMirrorDomMeasurementStubs } from "./spike/domTestSupport";

it("waits for the end of a drag even outside the editor and removes listeners on teardown", () => {
  vi.useFakeTimers();
  const dom = document.createElement("div");
  const toolbar = document.createElement("div");
  const view = { dom, editable: true } as unknown as EditorView;
  const dispose = bindSelectionToolbar(toolbar, view, vi.fn());
  const press = (button = 0) =>
    dom.dispatchEvent(new MouseEvent("pointerdown", { button, cancelable: true }));
  try {
    press(2);
    expect(toolbar.dataset.selecting).toBeUndefined();
    expect(press()).toBe(true);
    vi.advanceTimersByTime(500);
    expect(toolbar.dataset.selecting).toBe("true");
    window.dispatchEvent(new Event("pointerup"));
    press();
    vi.advanceTimersByTime(100);
    expect(toolbar.dataset.selecting).toBe("true");
    window.dispatchEvent(new Event("pointercancel"));
    vi.advanceTimersByTime(100);
    expect(toolbar.dataset.selecting).toBeUndefined();
    press();
  } finally {
    dispose();
    vi.useRealTimers();
  }
  press();
  expect(toolbar.dataset.selecting).toBeUndefined();
});

it("keeps a completed highlight dismissed only for that selection", async () => {
  const dom = document.createElement("div");
  const toolbar = document.createElement("div");
  const selection = { from: 2, to: 8 };
  const view = { dom, editable: true, state: { selection } } as unknown as EditorView;
  const dispose = bindSelectionToolbar(toolbar, view, vi.fn());
  try {
    toolbar.dataset.dismissed = "2:8";
    toolbar.dataset.show = "true";
    await Promise.resolve();
    expect(toolbar.dataset.dismissed).toBe("2:8");
    selection.to++;
    toolbar.style.left = "10px";
    await Promise.resolve();
    expect(toolbar.dataset.dismissed).toBeUndefined();
    toolbar.dataset.dismissed = "2:9";
    dom.dispatchEvent(new MouseEvent("pointerdown"));
    expect(toolbar.dataset.dismissed).toBeUndefined();
  } finally {
    dispose();
  }
});

it("stays near a selection to the right of a heading and avoids actual text", async () => {
  installCodeMirrorDomMeasurementStubs();
  const dom = document.createElement("div");
  dom.innerHTML = "<h2>标题</h2><p>选择这段文字</p>";
  const toolbar = document.createElement("div");
  const heading = dom.firstElementChild!;
  const text = dom.lastElementChild!.firstChild!;
  document.body.append(dom, toolbar);
  const view = { dom, editable: true } as unknown as EditorView;
  const selection = window.getSelection()!;
  selection.setBaseAndExtent(text, 1, text, 4);
  const measure = vi
    .spyOn(Range.prototype, "getBoundingClientRect")
    .mockReturnValue(new DOMRect(10, 150, 60, 28));
  vi.spyOn(heading, "getBoundingClientRect").mockReturnValue(new DOMRect(10, 150, 780, 28));
  let left = 320;
  vi.spyOn(toolbar, "getBoundingClientRect").mockImplementation(
    () =>
      new DOMRect(
        left + (parseFloat(toolbar.style.translate) || 0),
        140 + (parseFloat(toolbar.style.translate.split(" ")[1] || "") || 0),
        220,
        42,
      ),
  );
  const dispose = bindSelectionToolbar(toolbar, view, vi.fn());
  try {
    toolbar.dataset.show = "true";
    await Promise.resolve();
    expect(toolbar.style.translate).toBe("");
    left = 30;
    toolbar.style.left = "30px";
    await Promise.resolve();
    expect(toolbar.style.translate).toBe("48px 0px");
    measure.mockImplementation(function (this: Range) {
      return this.collapsed ? new DOMRect(0, 192, 0, 18) : new DOMRect(10, 150, 235, 28);
    });
    const block = vi
      .spyOn(dom.lastElementChild!, "getBoundingClientRect")
      .mockReturnValue(new DOMRect(10, 186, 720, 60));
    toolbar.style.left = "31px";
    await Promise.resolve();
    expect(toolbar.style.translate).toBe("0px -38px");
    block.mockReturnValue(new DOMRect(10, 186, 720, 30));
    toolbar.style.left = "32px";
    await Promise.resolve();
    expect(toolbar.style.translate).toBe("0px 78px");
    toolbar.dataset.show = "false";
    await Promise.resolve();
    expect(toolbar.style.translate).toBe("");
    expect(selection.toString()).toBe("择这段");
  } finally {
    dispose();
    measure.mockRestore();
    selection.removeAllRanges();
    dom.remove();
    toolbar.remove();
  }
});
