import { describe, expect, it, vi } from "vitest";

import {
  createMermaidPreviewController,
  reserveDiagramHeight,
  syncDiagramTools,
} from "./mermaidPreview";

interface Deferred<T> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((next) => {
    resolve = next;
  });
  return { promise, resolve };
}

async function flushPromises(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

const diagram = (root: HTMLElement) =>
  root.querySelector(".visual-mermaid-preview__canvas")?.shadowRoot?.querySelector("svg");

describe("Mermaid preview controller", () => {
  it("switches only plain flowcharts in place, ignoring stale layouts and preserving viewer source", async () => {
    const root = document.createElement("div");
    const first = deferred<string>();
    const render = vi
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockResolvedValue('<svg id="second"></svg>');
    const controller = createMermaidPreviewController(root, () => false, render);
    const source = "flowchart LR\nA-->B";
    root.innerHTML = controller.renderPreview("mermaid", source)!;
    await flushPromises();
    expect(render.mock.calls[0]![0]).toContain("curve: step");
    controller.setStyle("sketch");
    await flushPromises();
    expect(render.mock.calls[1]![0]).toContain("look: handDrawn");
    first.resolve('<svg id="old"></svg>');
    await flushPromises();
    expect(diagram(root)?.id).toBe("second");
    expect(
      controller.sourceFor(root.querySelector<HTMLElement>("[data-visual-mermaid-id]")!),
    ).toBe(source);
    const custom = "graph LR\nA-->B\nstyle A fill:#abc";
    root.innerHTML = controller.renderPreview("mermaid", custom)!;
    await flushPromises();
    controller.setStyle("engineering");
    expect(render).toHaveBeenCalledTimes(3);
    expect(render).toHaveBeenLastCalledWith(custom);
    controller.dispose();
  });
  it("resolves zoom from the current canvas only, including while edits are pending", async () => {
    const root = document.createElement("div");
    root.innerHTML =
      '<div class="milkdown-code-block"><div class="tools"><button class="language-button">Mermaid</button><div class="tools-button-group"></div></div><div class="preview"></div></div>';
    const language = root.querySelector("button")!;
    const preview = root.querySelector(".preview")!;
    const controller = createMermaidPreviewController(
      root,
      () => false,
      async () => "<svg></svg>",
    );
    for (const reading of [false, true, false])
      syncDiagramTools(language, "Mermaid", reading, "放大查看");
    expect(language).toBeDisabled();
    const zoom = root.querySelector<HTMLElement>(".tools-button-group button")!;
    expect(zoom).toBeDisabled();
    expect(zoom).toHaveAccessibleName("放大查看");
    expect(root.querySelectorAll(".visual-mermaid-preview__open")).toHaveLength(1);
    preview.innerHTML = controller.renderPreview("mermaid", "graph LR\nA-->B")!;
    await flushPromises();
    const canvas = root.querySelector<HTMLElement>("[data-visual-mermaid-id]")!;
    expect(zoom).toBeEnabled();
    expect(controller.sourceFor(zoom)).toBe("graph LR\nA-->B");
    preview.innerHTML = controller.renderPreview("mermaid", "graph LR\nB-->C")!;
    expect(controller.sourceFor(zoom)).toBeUndefined();
    expect(controller.sourceFor(canvas)).toBeUndefined();
    await flushPromises();
    expect(controller.sourceFor(zoom)).toBe("graph LR\nB-->C");
    syncDiagramTools(language, "Java", false, "放大查看");
    expect(language).toBeEnabled();
    expect(root.contains(zoom)).toBe(false);
    controller.dispose();
  });

  it("separates queued long-note mounts and respects cancellation and renewed input", () => {
    vi.useFakeTimers();
    const scroller = document.createElement("div");
    const controller = createMermaidPreviewController(
      scroller,
      () => false,
      undefined,
      undefined,
      scroller,
      true,
    );
    try {
      const calls: number[] = [];
      controller.onScroll(410);
      controller.scheduleMount(() => calls.push(1));
      const cancel = controller.scheduleMount(() => calls.push(2));
      controller.scheduleMount(() => calls.push(3));
      vi.advanceTimersByTime(101);
      expect(calls).toEqual([1]);
      cancel?.();
      controller.onInteraction();
      vi.advanceTimersByTime(150);
      expect(calls).toEqual([1]);
      vi.advanceTimersByTime(50);
      expect(calls).toEqual([1, 3]);
      controller.onScroll(0);
      controller.scheduleMount(() => calls.push(4));
      controller.scheduleMount(() => calls.push(5));
      vi.advanceTimersByTime(101);
      controller.dispose();
      vi.advanceTimersByTime(300);
      expect(calls).toEqual([1, 3, 4]);
    } finally {
      controller.dispose();
      vi.useRealTimers();
    }
  });

  it("keeps uncached diagrams out of the last code measurement frame after a fling", async () => {
    vi.useFakeTimers();
    let notify!: (el: Element) => void;
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(cb: IntersectionObserverCallback) {
          notify = (target) =>
            cb(
              [{ target, isIntersecting: true } as IntersectionObserverEntry],
              this as unknown as IntersectionObserver,
            );
        }
        observe = vi.fn();
        unobserve = vi.fn();
        disconnect = vi.fn();
      },
    );
    const root = document.createElement("div");
    const render = vi.fn(async () => "<svg/>");
    const controller = createMermaidPreviewController(
      root,
      () => false,
      render,
      undefined,
      root,
      true,
    );
    try {
      controller.onScroll(900);
      controller.scheduleMount(() => {
        root.innerHTML = controller.renderPreview("mermaid", "flowchart LR\nA-->B")!;
      });
      await vi.advanceTimersByTimeAsync(101);
      notify(root.firstElementChild!);
      expect(render).not.toHaveBeenCalled();
      controller.onInteraction();
      await vi.advanceTimersByTimeAsync(125);
      expect(render).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(55);
      expect(render).toHaveBeenCalledOnce();
      expect(diagram(root)).not.toBeNull();
    } finally {
      controller.dispose();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it("keeps the natural diagram height when a short note opens in the background", async () => {
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        observe = vi.fn();
        disconnect = vi.fn();
      },
    );
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    const scroller = document.createElement("div");
    const root = scroller.appendChild(document.createElement("div"));
    root.className = "milkdown-code-block";
    const render = vi.fn(async () => "<svg/>");
    const controller = createMermaidPreviewController(
      root,
      () => false,
      render,
      undefined,
      scroller,
    );
    try {
      root.innerHTML = controller.renderPreview("mermaid", "short")!;
      await flushPromises();
      expect(root.style.getPropertyValue("--deferred-diagram-height")).toBe("");
      expect(render).toHaveBeenCalledOnce();
    } finally {
      controller.dispose();
      hidden.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("skips diagrams crossed at speed and renders the visible one on return", async () => {
    vi.useFakeTimers();
    const scroller = document.createElement("div");
    const root = scroller.appendChild(document.createElement("div"));
    root.className = "milkdown-code-block";
    const render = vi.fn(async () => "<svg><text>back</text></svg>");
    const disconnect = vi.fn();
    const observe = vi.fn();
    let intersect!: (target: Element, isIntersecting: boolean) => void;
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(callback: IntersectionObserverCallback) {
          intersect = (target, isIntersecting) =>
            callback(
              [{ target, isIntersecting } as IntersectionObserverEntry],
              this as unknown as IntersectionObserver,
            );
        }
        observe = observe;
        unobserve = vi.fn();
        disconnect = disconnect;
      },
    );
    const controller = createMermaidPreviewController(
      root,
      () => false,
      render,
      undefined,
      scroller,
      true,
    );
    try {
      controller.onScroll(180);
      root.innerHTML =
        controller.renderPreview("mermaid", "first")! +
        controller.renderPreview("mermaid", "second")!;
      await vi.advanceTimersByTimeAsync(0);
      const [first, second] = root.children;
      expect(observe).toHaveBeenCalledWith(first);
      const height = root.dataset.diagramHeight;
      expect(root.style.getPropertyValue("--deferred-diagram-height")).toBe("");
      expect(
        (first as HTMLElement).style.getPropertyValue("--deferred-diagram-height"),
      ).toBe(height);
      expect(height).toBe("160px");
      intersect(first!, true);
      await vi.advanceTimersByTimeAsync(80);
      controller.onScroll(360);
      intersect(first!, false);
      intersect(second!, true);
      await vi.advanceTimersByTimeAsync(70);
      expect(render).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(60);
      expect(render).toHaveBeenCalledExactlyOnceWith("second");
      expect(diagram(root)).toHaveTextContent("back");
      expect(
        (second as HTMLElement).style.getPropertyValue("--deferred-diagram-height"),
      ).toBe(height);
      expect(root.querySelector("svg")).toBeNull();
      controller.onInteraction();
      intersect(first!, true);
      await vi.advanceTimersByTimeAsync(120);
      controller.onInteraction();
      await vi.advanceTimersByTimeAsync(80);
      expect(render).toHaveBeenCalledTimes(1);
      scroller.dataset.parkedVisual = "";
      await vi.advanceTimersByTimeAsync(250);
      expect(render).toHaveBeenCalledTimes(1);
      delete scroller.dataset.parkedVisual;
      controller.onInteraction();
      await vi.advanceTimersByTimeAsync(180);
      expect(render).toHaveBeenLastCalledWith("first");
      controller.onScroll(600);
      root.innerHTML = controller.renderPreview("mermaid", "discarded")!;
      await vi.advanceTimersByTimeAsync(0);
      intersect(root.children[0]!, true);
      controller.dispose();
      expect(disconnect).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(200);
      expect(render).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
  it("ignores an older async result and keeps viewer source aligned with the visible graph", async () => {
    const root = document.createElement("div");
    const oldRender = deferred<string>();
    const newRender = deferred<string>();
    const renderSvg = vi
      .fn<(source: string) => Promise<string>>()
      .mockReturnValueOnce(oldRender.promise)
      .mockReturnValueOnce(newRender.promise);
    const preview = createMermaidPreviewController(root, () => false, renderSvg);

    const oldMarkup = preview.renderPreview("mermaid", "old --> graph");
    if (!oldMarkup) throw new Error("Old Mermaid preview was not created");
    root.innerHTML = oldMarkup;
    await flushPromises();
    expect(renderSvg).toHaveBeenCalledWith("old --> graph");

    const newMarkup = preview.renderPreview("mermaid", "new --> graph");
    if (!newMarkup) throw new Error("New Mermaid preview was not created");
    root.innerHTML = newMarkup;

    newRender.resolve("<svg><text>new graph</text></svg>");
    await flushPromises();
    const button = root.querySelector<HTMLElement>("[data-visual-mermaid-id]");
    expect(diagram(root)).toHaveTextContent("new graph");
    if (!button) throw new Error("Current Mermaid viewer button was not created");
    expect(preview.sourceFor(button)).toBe("new --> graph");

    oldRender.resolve("<svg><text>stale graph</text></svg>");
    await flushPromises();
    expect(diagram(root)).toHaveTextContent("new graph");
    expect(diagram(root)).not.toHaveTextContent("stale graph");
    preview.dispose();
  });

  it("waits for a delayed heavy-document mount and cancels pending observers", async () => {
    const root = document.createElement("div");
    const render = deferred<string>();
    const preview = createMermaidPreviewController(
      root,
      () => false,
      () => render.promise,
    );
    const markup = preview.renderPreview("mermaid", "slow --> document");
    if (!markup) throw new Error("Mermaid preview was not created");

    render.resolve("<svg><text>mounted later</text></svg>");
    await flushPromises();
    expect(root).toBeEmptyDOMElement();

    root.innerHTML = markup;
    await flushPromises();
    expect(diagram(root)).toHaveTextContent("mounted later");
    preview.dispose();

    const cancelledRoot = document.createElement("div");
    const cancelledRender = deferred<string>();
    const cancelledPreview = createMermaidPreviewController(
      cancelledRoot,
      () => false,
      () => cancelledRender.promise,
    );
    const cancelledMarkup = cancelledPreview.renderPreview("mermaid", "cancelled");
    if (!cancelledMarkup) throw new Error("Cancelable preview was not created");
    cancelledRender.resolve("<svg><text>must not mount</text></svg>");
    await flushPromises();
    cancelledPreview.dispose();
    cancelledRoot.innerHTML = cancelledMarkup;
    await flushPromises();
    expect(cancelledRoot).toHaveTextContent("正在渲染图表");
    expect(cancelledRoot).not.toHaveTextContent("must not mount");
  });

  it("drops queued layouts on teardown and never writes late SVG into the old view", async () => {
    const root = document.createElement("div");
    const slow = deferred<string>();
    const render = vi.fn(() => slow.promise);
    const controller = createMermaidPreviewController(root, () => false, render);
    root.innerHTML = Array.from({ length: 10 }, (_, i) =>
      controller.renderPreview("mermaid", String(i)),
    ).join("");
    await flushPromises();
    expect(render).toHaveBeenCalledTimes(2);
    controller.dispose();
    slow.resolve("<svg/>");
    await flushPromises();
    await flushPromises();
    expect(render).toHaveBeenCalledTimes(2);
    expect(diagram(root)).toBeUndefined();
  });

  it("uses the active locale for loading, failure, and viewer actions", async () => {
    const root = document.createElement("div");
    const preview = createMermaidPreviewController(
      root,
      () => false,
      async () => "<svg><text>diagram</text></svg>",
      {
        renderFailed: "Diagram rendering failed",
        rendering: "Rendering diagram…",
      },
    );

    const markup = preview.renderPreview("mermaid", "flowchart LR");
    if (!markup) throw new Error("Mermaid preview was not created");
    expect(markup).toContain("Rendering diagram…");
    root.innerHTML = markup;
    await flushPromises();
    expect(diagram(root)).toHaveTextContent("diagram");
    preview.dispose();

    const errorRoot = document.createElement("div");
    const errorPreview = createMermaidPreviewController(
      errorRoot,
      () => false,
      () => Promise.reject("failed"),
      {
        renderFailed: "Diagram rendering failed",
        rendering: "Rendering diagram…",
      },
    );
    const errorMarkup = errorPreview.renderPreview("mermaid", "invalid");
    if (!errorMarkup) throw new Error("Mermaid error preview was not created");
    errorRoot.innerHTML = errorMarkup;
    await flushPromises();
    expect(errorRoot).toHaveTextContent("Diagram rendering failed");
    errorPreview.dispose();
  });
});
it("budgets height before a sequence diagram mounts without changing flowchart reservations", () => {
  const block = document.createElement("div");
  reserveDiagramHeight(block, "sequenceDiagram\nA->>B: read");
  expect(block.dataset.diagramHeight).toBe("274px");
  reserveDiagramHeight(block, "sequenceDiagram\n" + "A->>B: read\n".repeat(80));
  expect(block.dataset.diagramHeight).toBe("560px");
  reserveDiagramHeight(block, "graph LR\nA-->B");
  expect(block.dataset.diagramHeight).toBe("160px");
});
