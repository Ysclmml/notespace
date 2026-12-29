import { CodeMirrorBlock, defaultConfig } from "@milkdown/kit/component/code-block";
import { Schema } from "@milkdown/kit/prose/model";
import type { EditorView } from "@milkdown/kit/prose/view";
import { beforeAll, expect, it, vi } from "vitest";
import { installCodeMirrorDomMeasurementStubs } from "./spike/domTestSupport";
import { createMermaidPreviewController } from "./mermaidPreview";

beforeAll(() => installCodeMirrorDomMeasurementStubs());

it("releases offscreen editors and ignores language loads belonging to a previous mount", async () => {
  const schema = new Schema({
    nodes: {
      doc: { content: "code_block+" },
      text: {},
      code_block: { content: "text*", attrs: { language: { default: "" } } },
    },
  });
  let notify!: IntersectionObserverCallback;
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(
        callback: IntersectionObserverCallback,
        options?: IntersectionObserverInit,
      ) {
        if (options?.rootMargin === "200px") notify = callback;
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  let finish!: (language: []) => void;
  const language = new Promise<[]>((resolve) => {
    finish = resolve;
  });
  const loader = {
    load: vi.fn().mockReturnValueOnce(language).mockResolvedValue(undefined),
    getAll: () => [],
  };
  const previews = createMermaidPreviewController(
    document.body,
    () => false,
    undefined,
    undefined,
    document.body,
    true,
  );
  const config = { ...defaultConfig, scheduleMount: previews.scheduleMount };
  const block = new CodeMirrorBlock(
    schema.node("code_block", { language: "python" }, schema.text("print(1)")),
    { root: document, editable: false } as EditorView,
    () => 0,
    loader as unknown as ConstructorParameters<typeof CodeMirrorBlock>[3],
    config,
  );
  document.body.append(block.dom);
  const visible = (isIntersecting: boolean) =>
    notify(
      [
        {
          target: block.dom,
          isIntersecting,
          intersectionRatio: isIntersecting ? 1 : 0,
          time: performance.now(),
          boundingClientRect: new DOMRect(),
          intersectionRect: new DOMRect(),
          rootBounds: null,
        },
      ],
      {} as IntersectionObserver,
    );
  try {
    visible(true);
    const first = block.cm;
    expect(first).toBeDefined();
    block.selected.value = true;
    visible(false);
    vi.advanceTimersByTime(CodeMirrorBlock.TEARDOWN_DELAY + 1);
    expect(block.cm).toBe(first);
    block.selected.value = false;
    visible(true);
    visible(false);
    vi.advanceTimersByTime(CodeMirrorBlock.TEARDOWN_DELAY + 1);
    expect(block.cm).toBeUndefined();
    expect(block.app).toBeUndefined();
    expect(block.dom.querySelector("pre")?.textContent).toBe("print(1)");
    block.dom.setAttribute("data-stable-placeholder", "");
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    visible(true);
    vi.advanceTimersByTime(500);
    expect(block.cm).toBeUndefined();
    visible(false);
    hidden.mockReturnValue(false);
    previews.onInteraction();
    vi.advanceTimersByTime(180);
    expect(block.cm).toBeUndefined();
    visible(true);
    visible(false);
    vi.advanceTimersByTime(150);
    expect(block.cm).toBeUndefined();
    visible(true);
    hidden.mockReturnValue(true);
    vi.advanceTimersByTime(150);
    expect(block.cm).toBeUndefined();
    hidden.mockReturnValue(false);
    previews.onInteraction();
    vi.advanceTimersByTime(120);
    previews.onInteraction();
    vi.advanceTimersByTime(100);
    expect(block.cm).toBeUndefined();
    vi.advanceTimersByTime(150);
    expect(block.cm).not.toBe(first);
    expect(block.cm.state.doc.toString()).toBe("print(1)");
    const dispatch = vi.spyOn(block.cm, "dispatch");
    finish([]);
    await language;
    expect(dispatch).not.toHaveBeenCalled();
    visible(false);
    vi.advanceTimersByTime(CodeMirrorBlock.TEARDOWN_DELAY + 1);
    hidden.mockReturnValue(true);
    visible(true);
    vi.advanceTimersByTime(150);
    hidden.mockRestore();
  } finally {
    block.destroy();
    previews.onInteraction();
    vi.advanceTimersByTime(200);
    previews.dispose();
    block.dom.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
  expect(block.cm).toBeUndefined();
});
