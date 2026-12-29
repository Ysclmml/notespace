import { Schema } from "@milkdown/kit/prose/model";
import katex from "katex";
import { afterEach, expect, it, vi } from "vitest";
import { createInlineMathView } from "./inlineMathView";

const schema = new Schema({
  nodes: {
    doc: { content: "inline*" },
    text: { group: "inline" },
    math_inline: {
      inline: true,
      group: "inline",
      attrs: { value: {} },
      toDOM(node) {
        const dom = document.createElement("span");
        dom.dataset.type = "math_inline";
        dom.dataset.value = node.attrs.value;
        katex.render(node.attrs.value, dom, { throwOnError: false });
        return dom;
      },
    },
  },
});
const formula = (value: string) => schema.node("math_inline", { value });

function setup() {
  let callback: IntersectionObserverCallback;
  const disconnect = vi.fn();
  const unobserve = vi.fn();
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(cb: IntersectionObserverCallback) {
        callback = cb;
      }
      observe() {}
      unobserve = unobserve;
      disconnect = disconnect;
    },
  );
  const scroller = document.createElement("div");
  const math = createInlineMathView(scroller, true);
  return {
    scroller,
    math,
    unobserve,
    disconnect,
    notify(target: Node, isIntersecting = true) {
      callback(
        [{ target, isIntersecting } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
    },
  };
}

afterEach(() => vi.unstubAllGlobals());

it.each(["ready", "loading", "wide"])(
  "premeasures only reusable long-note equation boxes (%s)",
  async (mode) => {
    const { math, scroller } = setup();
    const blocks = new Schema({
      nodes: {
        doc: { content: "code_block+" },
        code_block: { content: "text*", attrs: { language: { default: "LaTeX" } } },
        text: {},
      },
    });
    const doc = blocks.node(
      "doc",
      null,
      Array.from({ length: 300 }, (_, i) =>
        blocks.node("code_block", null, blocks.text("a_" + (i % 10))),
      ),
    );
    const previous = Object.getOwnPropertyDescriptor(document, "fonts");
    const metrics = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue({ height: 48 } as DOMRect);
    const render = vi.spyOn(katex, "render");
    const style = document.createElement("style");
    style.textContent = ".visual-math-samples{font-size:16px}";
    document.head.appendChild(style);
    document.body.appendChild(scroller);
    Object.defineProperty(scroller, "offsetWidth", { value: 600 });
    const width = vi
      .spyOn(Element.prototype, "scrollWidth", "get")
      .mockReturnValue(mode === "wide" ? 800 : 0);
    Object.defineProperty(document, "fonts", {
      configurable: true,
      value: Object.assign(
        [
          {
            family: "KaTeX_Math",
            status: mode === "loading" ? "loading" : "loaded",
            loaded: Promise.resolve(),
          },
        ],
        { load: async () => [{}] },
      ),
    });
    try {
      math.prepare("$a_0$");
      await math.beforeLayout();
      math.prime(doc);
      expect(render).toHaveBeenCalledOnce();
      expect(scroller.childElementCount).toBe(0);
      scroller.innerHTML =
        '<div data-measure-equation><pre class="milkdown-code-block-placeholder"><code>a_7</code></pre></div>';
      math.beforeFirstLayout();
      const pre = scroller.querySelector("pre")!;
      expect(pre.style.height.includes("3em")).toBe(mode === "ready");
      await math.mounted();
      expect(render).toHaveBeenCalledTimes(mode === "ready" ? 1 : 2);
      expect(pre.textContent).toBe("a_7");
      expect(pre.style.height).toContain("3em");
      expect(math.takeEquationSizes()?.heights).toEqual(
        mode === "wide" ? [] : [["a_0", 3]],
      );
    } finally {
      scroller.remove();
      style.remove();
      render.mockRestore();
      metrics.mockRestore();
      width.mockRestore();
      math.destroy();
      if (previous) Object.defineProperty(document, "fonts", previous);
      else Reflect.deleteProperty(document, "fonts");
    }
  },
);

it("measures bounded display layouts before restoring position without replacing source content", async () => {
  const { scroller, math } = setup();
  const rect = vi
    .spyOn(HTMLElement.prototype, "getBoundingClientRect")
    .mockImplementation(function (this: HTMLElement) {
      return { height: this.classList.contains("katex-display") ? 61 : 0 } as DOMRect;
    });
  try {
    for (const tex of ["x_{1}", "x_{2}", String.raw`\frac{`]) {
      const block = document.createElement("div");
      block.setAttribute("data-measure-equation", "");
      block.innerHTML = '<pre class="milkdown-code-block-placeholder"><code></code></pre>';
      block.querySelector("code")!.textContent = tex;
      scroller.appendChild(block);
    }
    await math.mounted();
    expect(scroller.querySelector(".visual-math-samples")).toBeNull();
    const stable = scroller.querySelectorAll<HTMLElement>(
      '[data-stable-placeholder="math"]',
    );
    expect(
      Array.from(stable, (b) => [
        b.textContent,
        b.querySelector("pre")!.style.height,
        b.style.getPropertyValue("--equation-height"),
      ]),
    ).toEqual([
      ["x_{1}", "61px", ""],
      ["x_{2}", "61px", ""],
    ]);
  } finally {
    rect.mockRestore();
    math.destroy();
  }
});

it("restores only matching display geometry and remeasures on width or typography changes", async () => {
  const render = vi.spyOn(katex, "render");
  try {
    for (const [width, font, expected] of [
      [600, "17px", 0],
      [400, "17px", 1],
      [600, "22px", 1],
    ] as const) {
      const { scroller, math } = setup();
      scroller.style.setProperty("--app-editor-font-size", font);
      Object.defineProperty(scroller, "offsetWidth", { value: width });
      scroller.innerHTML =
        '<div data-measure-equation><pre class="milkdown-code-block-placeholder"><code>x_{2}</code></pre></div>';
      math.restore([], {
        layout: [600, "", "17px", window.devicePixelRatio].join("/"),
        heights: [["x_{0}", 2]],
      });
      render.mockClear();
      await math.mounted();
      expect(render).toHaveBeenCalledTimes(expected);
      expect(scroller.textContent).toBe("x_{2}");
      expect(scroller.querySelector("pre")?.style.height.includes("2em")).toBe(!expected);
      math.destroy();
    }
  } finally {
    render.mockRestore();
  }
});

it("shares only the measured space, preserves the actual formula and ignores detached callbacks", async () => {
  const { math, notify, disconnect, unobserve } = setup();
  math.restore([["x_{000}", [3, 1.25, 0.25]]]);
  const first = math.view(formula("x_{123}"));
  const second = math.view(formula("x_{456}"));
  const third = math.view(formula("x_{789}"));
  await math.mounted();
  const dom = first.dom as HTMLElement;
  expect(dom.dataset.value).toBe("x_{123}");
  expect(dom.querySelector<HTMLElement>(".katex-strut")?.style.width).toBe("3em");
  notify(dom, false);
  expect(dom.querySelector("annotation")).toBeNull();
  notify(dom);
  expect(dom.querySelector("annotation")?.textContent).toBe("x_{123}");
  expect(dom.hasAttribute("aria-label")).toBe(false);
  expect(unobserve).not.toHaveBeenCalledWith(dom);
  second.destroy?.();
  expect(unobserve).toHaveBeenCalledWith(second.dom);
  notify(second.dom);
  expect(second.dom.textContent).toBe("");
  math.destroy();
  notify(third.dom);
  expect(third.dom.textContent).toBe("");
  first.destroy?.();
  third.destroy?.();
  expect(unobserve).toHaveBeenCalledOnce();
  expect(disconnect).toHaveBeenCalledOnce();
});

it("skips measured formulas passed during a fling without starving visible ones", async () => {
  const { math, notify } = setup();
  math.restore([["x_{000}", [3, 1.25, 0.25]]]);
  const passed = math.view(formula("x_{101}")).dom as HTMLElement;
  const visible = math.view(formula("x_{102}")).dom as HTMLElement;
  await math.mounted();
  vi.useFakeTimers();
  try {
    math.onScroll(500);
    notify(passed);
    notify(passed, false);
    notify(visible);
    expect(visible.querySelector("annotation")).toBeNull();
    for (let i = 2; i <= 6; i++) {
      vi.advanceTimersByTime(45);
      math.onScroll(500 * i);
    }
    expect(passed.querySelector("annotation")).toBeNull();
    expect(visible.querySelector("annotation")?.textContent).toBe("x_{102}");
    notify(passed);
    math.destroy();
    vi.advanceTimersByTime(200);
    expect(passed.querySelector("annotation")).toBeNull();
  } finally {
    math.destroy();
    vi.useRealTimers();
  }
});

it("reclaims distant math without moving selection or losing the exact TeX on return", async () => {
  const { math, scroller, notify } = setup();
  math.restore([["x_{000}", [3, 1.25, 0.25]]]);
  const nodes = Array.from(
    { length: 70 },
    (_, i) => math.view(formula(`x_{${100 + i}}`)).dom as HTMLElement,
  );
  document.body.append(scroller);
  try {
    scroller.append(...nodes);
    await math.mounted();
    nodes.forEach((dom) => notify(dom));
    const selected = nodes[1]!;
    const evicted = nodes[2]!;
    const selection = document.getSelection()!;
    selection.collapse(selected.querySelector("annotation")!, 0);
    nodes.slice(1, -1).forEach((dom) => notify(dom, false));
    expect(nodes[0]!.querySelector("annotation")).not.toBeNull();
    expect(selected.contains(selection.anchorNode)).toBe(true);
    expect(evicted.querySelector("annotation")).toBeNull();
    expect(evicted.getAttribute("aria-label")).toBe("x_{102}");
    expect(evicted.querySelector<HTMLElement>(".katex-strut")?.style.width).toBe("3em");
    expect(nodes[65]!.querySelector("annotation")).not.toBeNull();
    selection.removeAllRanges();
    notify(nodes[69]!, false);
    expect(selected.querySelector("annotation")).toBeNull();
    notify(evicted);
    expect(evicted.querySelector("annotation")?.textContent).toBe("x_{102}");
  } finally {
    math.destroy();
    scroller.remove();
  }
});

it("reserves only equal-width digits in supported notation, leaving other glyphs alone", async () => {
  const { math, notify } = setup();
  const formulas = [
    "\\mathbb{E}[X_{12}]",
    "\\operatorname{softmax}(q_{12})",
    "\\int_0^{12} f(x)\\,dx",
    "\\hat{x}_{12}+\\mathbf{q}_{12}",
  ];
  math.restore(formulas.map((tex) => [tex.replace(/\d/gu, "0"), [4, 1, 0]]));
  const views = formulas.map((tex) => math.view(formula(tex)));
  const other = math.view(formula("\\hat{y}_{12}+\\mathbf{q}_{12}"));
  expect(other.dom.textContent).toContain("\\hat{y}");
  await math.mounted();
  views.forEach(({ dom }, index) => {
    expect(dom.textContent).toBe("");
    notify(dom);
    expect((dom as HTMLElement).querySelector("annotation")?.textContent).toBe(
      formulas[index],
    );
  });
  math.destroy();
});

it("starts local math fonts before layout without waiting for unrelated page fonts", async () => {
  const { math } = setup();
  const load = vi.fn(async () => [{}]);
  const ready = vi.fn();
  const fonts = Object.assign(
    [{ family: "UI", status: "loading", loaded: new Promise(() => {}) }],
    { load },
  );
  Object.defineProperty(fonts, "ready", { get: ready });
  const previous = Object.getOwnPropertyDescriptor(document, "fonts");
  Object.defineProperty(document, "fonts", { value: fonts, configurable: true });
  try {
    math.prepare("$\\mathbb{R}$");
    expect(load).toHaveBeenCalledWith("16px KaTeX_AMS");
    math.view(formula("x_1"));
    const next = math.view(formula("x_2"));
    await math.mounted();
    expect(ready).not.toHaveBeenCalled();
    expect(next.dom.textContent).toContain("x_2");
  } finally {
    math.destroy();
    if (previous) Object.defineProperty(document, "fonts", previous);
    else Reflect.deleteProperty(document, "fonts");
  }
});

it("bounds font warmup and cancels it when a tab closes", async () => {
  vi.useFakeTimers();
  const { math } = setup();
  const previous = Object.getOwnPropertyDescriptor(document, "fonts");
  Object.defineProperty(document, "fonts", {
    value: Object.assign([], { load: () => new Promise(() => {}) }),
    configurable: true,
  });
  try {
    math.prepare("$x$");
    const warmed = vi.fn();
    const waiting = math.beforeLayout().then(warmed);
    await vi.advanceTimersByTimeAsync(39);
    expect(warmed).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await waiting;
    expect(warmed).toHaveBeenCalledOnce();
    const next = math.beforeLayout();
    math.destroy();
    await next;
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
    if (previous) Object.defineProperty(document, "fonts", previous);
    else Reflect.deleteProperty(document, "fonts");
  }
});

it("uses HTML samples even with a full cache and keeps the intrinsic layout if fonts fail", async () => {
  const { math, notify, scroller } = setup();
  math.restore(Array.from({ length: 2048 }, (_, i) => ["cached" + i, [2, 1, 0]]));
  const previous = Object.getOwnPropertyDescriptor(document, "fonts");
  Object.defineProperty(document, "fonts", {
    value: Object.assign([], { load: async () => [] }),
    configurable: true,
  });
  try {
    math.prepare("$x$");
    for (let i = 0; i < 32; i++) math.view(formula("a".repeat(i + 1)));
    const tex = "a+b";
    const dom = math.view(formula(tex)).dom as HTMLElement;
    expect(dom.querySelector("annotation")).toBeNull();
    const removed = math.view(formula("x_1"));
    const remaining = math.view(formula("x_2")).dom as HTMLElement;
    removed.destroy?.();
    expect(scroller.firstChild).toBeNull();
    const ready = math.mounted();
    const rack = scroller.querySelector(".visual-math-samples");
    expect(rack?.getAttribute("aria-hidden")).toBe("true");
    expect(rack?.querySelector(".katex-html")).not.toBeNull();
    expect(await ready).toHaveLength(2048);
    expect(scroller.firstChild).toBeNull();
    expect(remaining.querySelector("annotation")?.textContent).toBe("x_2");
    expect(dom.querySelector(".katex-html")).not.toBeNull();
    expect(dom.querySelector("annotation")).toBeNull();
    notify(dom);
    expect(dom.querySelector("annotation")?.textContent).toBe(tex);
  } finally {
    math.destroy();
    if (previous) Object.defineProperty(document, "fonts", previous);
    else Reflect.deleteProperty(document, "fonts");
  }
});

it("restores full MathML when a unique layout-only sample cannot be measured", async () => {
  const { math } = setup();
  for (let i = 0; i < 32; i++) math.view(formula("a".repeat(i + 1)));
  const tex = "\\frac{x+y}{w}";
  const dom = math.view(formula(tex)).dom as HTMLElement;
  expect(dom.childElementCount).toBe(0);
  await math.mounted();
  expect(dom.querySelector("annotation")?.textContent).toBe(tex);
  math.destroy();
});

it("renders unmeasurable repeats, literal TeX dimensions and subsequent edits immediately", async () => {
  const { math } = setup();
  math.restore([[String.raw`\rule{0em}{0em}`, [1, 1, 0]]]);
  const dim = String.raw`\rule{2em}{3em}`;
  expect(math.view(formula(dim)).dom.textContent).toContain(dim);
  math.view(formula("y_1"));
  const next = math.view(formula("y_2"));
  expect(next.dom.textContent).toBe("");
  await math.mounted();
  expect(next.dom.textContent).toContain("y_2");
  expect(math.view(formula("y_3")).dom.textContent).toContain("y_3");
  math.destroy();
});
