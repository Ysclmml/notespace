import type { Node as ProseMirrorNode } from "@milkdown/kit/prose/model";
import type { NodeView } from "@milkdown/kit/prose/view";
import katex from "katex";
import { reserveFenceHeight } from "./fenceHeight";

// KaTeX Main uses tabular digits. Reuse only geometry, never content.
// Limit this to arithmetic and ordinary symbols. TeX dimensions, style
// switches and user macros must retain their exact source as the key.
function layoutKey(tex: string) {
  const plain = tex.replace(
    /\\,|\\(?:frac|sqrt|sum|prod|int|ln|log|exp|cdot|times|in|alpha|beta|gamma|delta|theta|sigma|pi|mathbb|mathbf|mathrm|mathcal|operatorname|hat|bar|vec)(?![a-zA-Z])/gu,
    "",
  );
  return /^[a-zA-Z0-9_^{}()[\] +./=*-]+$/u.test(plain) ? tex.replace(/[0-9]/gu, "0") : tex;
}

type Dimensions = [width: number, height: number, depth: number];
export type MathSizes = [string, Dimensions][];
export interface EquationSizes {
  layout: string;
  heights: [string, number][];
}
// Bound the session cache separately from the temporary first-layout samples.
const MAX_SIZES = 2048;
const MAX_SAMPLES = 8192;
// Keep recently seen formulas for a quick reverse scroll. The observer's
// margin already covers the text immediately above and below the viewport.
const MAX_OFFSCREEN = 64;

// Keep KaTeX's actual advance, ascent and depth. A wrapped formula, an error
// or any unknown layout always falls back to the stock renderer.
function measure(dom: HTMLElement): Dimensions | undefined {
  const content = dom.firstElementChild;
  if (!(content instanceof HTMLElement) || !content.classList.contains("katex")) return;
  const html = content.querySelector(".katex-html");
  if (!html || !html.childElementCount) return;
  // Italic glyphs can overhang the box. Measure the advance of the bases,
  // not scrollWidth. The first strut also reveals the actual baseline.
  const strut = html.firstElementChild?.firstElementChild;
  if (!(strut instanceof HTMLElement) || !strut.classList.contains("katex-strut")) return;
  let advance = 0;
  for (const base of html.children) {
    if (!base.classList.contains("katex-base")) return;
    advance += base.getBoundingClientRect().width;
  }
  const em = parseFloat(getComputedStyle(content).fontSize);
  const { width, height, bottom } = content.getBoundingClientRect();
  const depth =
    (bottom - strut.getBoundingClientRect().bottom) / em -
    parseFloat(strut.style.verticalAlign || "0");
  if (
    !(width > 0 && em > 0 && depth >= 0 && height / em > depth) ||
    Math.abs(advance - width) > 1
  )
    return;
  return [width / em, height / em, depth];
}

function placeholder(tex: string) {
  const dom = document.createElement("span");
  dom.dataset.type = "math_inline";
  dom.dataset.value = tex;
  dom.setAttribute("aria-label", tex);
  return dom;
}

function reserve(dom: Element, [width, height, depth]: Dimensions) {
  const box = document.createElement("span");
  box.className = "katex";
  const strut = document.createElement("span");
  strut.className = "katex-strut";
  strut.style.width = width + "em";
  strut.style.height = height + "em";
  strut.style.verticalAlign = -depth + "em";
  box.append(strut);
  dom.replaceChildren(box);
}

function render(node: ProseMirrorNode) {
  return node.type.spec.toDOM!(node) as HTMLElement;
}

export function createInlineMathView(scroller: HTMLElement, longDocument: boolean) {
  let templates: Map<string, HTMLElement> | undefined = new Map();
  const sizes = new Map<string, Dimensions>();
  const samples = new Map<string, HTMLElement>();
  let displaySizes: EquationSizes | undefined;
  const restoredHeights = new Map<string, number>();
  const deferred: [string, HTMLElement, HTMLElement?][] = [];
  const pending = new WeakMap<Element, ProseMirrorNode>();
  const measured = new WeakMap<Element, Dimensions>();
  const offscreen = new Set<Element>();
  const entering = new Set<Element>();
  let wake: number | undefined;
  let quietUntil = 0;
  let deadline = Infinity;
  let lastTop = 0;
  let observer: IntersectionObserver | undefined;
  const defer = longDocument && typeof IntersectionObserver !== "undefined";
  let disposed = false;
  let fontLoad: Promise<boolean> | undefined;
  let fontsReady = false;
  let rack: HTMLElement | undefined;
  let cancelWarmup: (() => void) | undefined;

  // Let the local faces requested by prepare() settle before synchronous
  // parsing and layout. A slow font must never hold up opening or switching.
  async function beforeLayout() {
    if (!fontLoad || disposed) return;
    try {
      fontsReady =
        (await Promise.race([
          fontLoad,
          new Promise<void>((resolve) => {
            const timer = window.setTimeout(resolve, 40);
            cancelWarmup = () => {
              window.clearTimeout(timer);
              resolve();
            };
          }),
        ])) === true;
    } finally {
      cancelWarmup?.();
      cancelWarmup = undefined;
    }
  }

  // Keep thousands of temporary HTML trees out of paragraph layout, the
  // ProseMirror observer and accessibility tree. Measure their intrinsic
  // advances in one contained subtree with the editor's actual font size.
  function sampleRack() {
    if (!rack) {
      rack = document.createElement("div");
      rack.className = "visual-math-samples";
      rack.setAttribute("aria-hidden", "true");
    }
    return rack;
  }

  function addSample(key: string, tex: string) {
    const sample = document.createElement("span");
    katex.render(tex, sample, { throwOnError: false, output: "html" });
    sampleRack().appendChild(sample);
    samples.set(key, sample);
    return sample;
  }

  function show(target: Element) {
    const node = pending.get(target);
    if (!node || disposed) return;
    offscreen.delete(target);
    if (!target.hasAttribute("aria-label")) return;
    // Without verified dimensions there is no safe way to shrink this view.
    if (!measured.has(target)) {
      observer?.unobserve(target);
      pending.delete(target);
    }
    target.removeAttribute("aria-label");
    target.replaceChildren(...render(node).childNodes);
  }

  function trimOffscreen() {
    if (offscreen.size <= MAX_OFFSCREEN) return;
    // Reading a selection endpoint after each replacement can force layout.
    const selection = scroller.ownerDocument.getSelection();
    const anchor = selection?.anchorNode ?? null;
    const focus = selection?.focusNode ?? null;
    for (const target of offscreen) {
      if (offscreen.size <= MAX_OFFSCREEN) break;
      const size = measured.get(target);
      const node = pending.get(target);
      // Preserve selection endpoints during a drag across multiple screens.
      if (!node || !size || target.contains(anchor) || target.contains(focus)) continue;
      offscreen.delete(target);
      target.setAttribute("aria-label", node.attrs.value);
      reserve(target, size);
    }
  }

  // Do not typeset every formula crossed by a fling. Only postpone boxes
  // whose exact size is known. Never postpone editing or the first layout.
  function flush() {
    if (disposed || wake !== undefined) return;
    if (!entering.size) {
      deadline = Infinity;
      return;
    }
    const wait = quietUntil - performance.now();
    if (wait > 0) {
      if (!Number.isFinite(deadline)) deadline = performance.now() + 200;
      wake = window.setTimeout(() => {
        wake = undefined;
        flush();
      }, wait);
      return;
    }
    deadline = Infinity;
    for (const target of entering) show(target);
    entering.clear();
  }

  function observe(dom: HTMLElement, size?: Dimensions) {
    if (size) {
      measured.set(dom, size);
      reserve(dom, size);
    }
    observer ??= new IntersectionObserver(
      (entries) => {
        if (disposed) return;
        for (const { target, isIntersecting } of entries) {
          if (!isIntersecting) {
            entering.delete(target);
            if (measured.has(target) && !target.hasAttribute("aria-label"))
              offscreen.add(target);
          } else if (measured.has(target)) {
            offscreen.delete(target);
            if (target.hasAttribute("aria-label")) entering.add(target);
          } else show(target);
        }
        flush();
        trimOffscreen();
      },
      { root: scroller, rootMargin: "1000px 0px" },
    );
    observer.observe(dom);
  }

  function view(node: ProseMirrorNode): NodeView {
    const tex: string = node.attrs.value;
    if (!templates || tex.length > 256) return { dom: render(node) };
    const key = defer ? layoutKey(tex) : tex;
    const size = sizes.get(key);
    const known = size || samples.has(key);
    // Only build the HTML layout tree for additional measurement samples.
    // The stock renderer supplies both HTML and MathML near the viewport.
    const layoutOnly = samples.size >= 32;
    if (defer && (known || layoutOnly)) {
      const dom = placeholder(tex);
      pending.set(dom, node);
      if (size) {
        observe(dom, size);
      } else {
        let sample: HTMLElement | undefined;
        if (!known && samples.size < MAX_SAMPLES) sample = addSample(key, tex);
        else if (!known) katex.render(tex, dom, { throwOnError: false, output: "html" });
        deferred.push([key, dom, sample]);
      }
      return {
        dom,
        destroy() {
          entering.delete(dom);
          offscreen.delete(dom);
          measured.delete(dom);
          if (pending.delete(dom)) observer?.unobserve(dom);
        },
      };
    }
    const cached = templates.get(tex);
    const dom = cached ? (cached.cloneNode(true) as HTMLElement) : render(node);
    if (!cached && tex.length <= 48 && templates.size < 32)
      templates.set(tex, dom.cloneNode(true) as HTMLElement);
    if (defer && samples.size < MAX_SAMPLES) {
      samples.set(key, dom);
    }
    return { dom };
  }

  // Read once while the editor is still empty on a cache hit. Only
  // intrinsic heights without horizontal scrollbars are reusable.
  function equationLayout() {
    const style = getComputedStyle(scroller);
    const width = scroller.offsetWidth;
    return width > 0
      ? [
          width,
          style.getPropertyValue("--prose-max"),
          style.getPropertyValue("--app-editor-font-size"),
          window.devicePixelRatio,
        ].join("/")
      : "";
  }

  function reserveEquation(block: HTMLElement, height: string) {
    block.removeAttribute("data-measure-equation");
    reserveFenceHeight(block, height);
    block.setAttribute("data-stable-placeholder", "math");
  }

  function displaySample(tex: string) {
    const sample = document.createElement("div");
    sample.className = "milkdown-code-block";
    try {
      katex.render(tex, sample, {
        displayMode: true,
        throwOnError: false,
        output: "html",
      });
    } catch {
      // An invalid formula must not prevent the editor from opening.
      return;
    }
    if (!sample.firstElementChild?.classList.contains("katex-display")) return;
    sampleRack().appendChild(sample);
    return sample;
  }

  // On a cold open, measure common layouts while the scroller is still empty.
  // Only repeated, short formulas benefit. Cap the scan and the number of
  // samples independently. Uncertain fonts and wide displays use mounted().
  function prime(doc: ProseMirrorNode) {
    if (!fontsReady || disposed || !scroller.isConnected || doc.childCount < 256) return;
    const displays = new Map<string, HTMLElement>();
    const seen = new Set<string>();
    let remainingNodes = 16_384;
    const attempted = new Set<string>();
    const consider = (tex: string, display: boolean) => {
      if (
        !tex ||
        tex.length > 128 ||
        /\\(?:def|gdef|href|html|rule|includegraphics|newcommand|renewcommand|phantom)/u.test(
          tex,
        )
      )
        return;
      const key = layoutKey(tex);
      const id = (display ? "d" : "i") + key;
      if (!seen.has(id)) {
        if (seen.size < 64) seen.add(id);
        return;
      }
      if (attempted.has(id)) return;
      attempted.add(id);
      if (display) {
        const sample = displaySample(tex);
        if (sample) displays.set(key, sample);
      } else addSample(key, tex);
    };
    for (const node of doc.content.content) {
      if (--remainingNodes < 0 || attempted.size >= 16) break;
      if (
        node.type.name === "code_block" &&
        String(node.attrs.language).trim().toLowerCase() === "latex" &&
        node.content.size <= 128
      ) {
        consider(node.textContent, true);
      } else if (node.type.name === "paragraph") {
        for (const child of node.content.content) {
          if (--remainingNodes < 0 || attempted.size >= 16) break;
          if (child.type.name === "math_inline") consider(child.attrs.value, false);
        }
      }
    }
    if (!rack) return;
    scroller.appendChild(rack);
    const fontSize = parseFloat(getComputedStyle(rack).fontSize);
    const layout = equationLayout();
    if (
      layout &&
      fontSize > 0 &&
      !Array.from(document.fonts).some(
        (face) =>
          face.family.includes("KaTeX") &&
          (face.status === "loading" || face.status === "error"),
      )
    ) {
      for (const [key, sample] of samples) {
        const size = measure(sample);
        if (size) sizes.set(key, size);
      }
      for (const [key, sample] of displays) {
        const display = sample.firstElementChild!;
        const height = display.getBoundingClientRect().height;
        if (height > 0 && display.scrollWidth <= display.clientWidth)
          restoredHeights.set(key, height / fontSize);
      }
      if (restoredHeights.size) displaySizes = { layout, heights: [...restoredHeights] };
    }
    samples.clear();
    rack.remove();
    rack = undefined;
  }

  // Share one font wait and one layout pass with inline math. Measure only a
  // bounded number of distinct display layouts. Never reuse rendered content.
  function sampleEquations() {
    const samples = new Map<string, { sample: HTMLElement; blocks: HTMLElement[] }>();
    if (!defer) return samples;
    let attempts = 0;
    for (const block of scroller.querySelectorAll<HTMLElement>("[data-measure-equation]")) {
      const tex = block.querySelector(".milkdown-code-block-placeholder code")?.textContent;
      if (!tex) continue;
      const id = layoutKey(tex);
      const known = restoredHeights.get(id);
      if (known) {
        reserveEquation(block, `${known}em`);
        continue;
      }
      let group = samples.get(id);
      if (!group) {
        if (attempts >= 64) continue;
        attempts++;
        const sample = displaySample(tex);
        if (!sample) continue;
        group = { sample, blocks: [] };
        samples.set(id, group);
      }
      group.blocks.push(block);
    }
    return samples;
  }

  let prepared: ReturnType<typeof sampleEquations> | undefined;
  function beforeFirstLayout() {
    if (restoredHeights.size && !disposed && !prepared) prepared = sampleEquations();
  }

  async function mounted(): Promise<MathSizes> {
    templates = undefined;
    if (disposed) return [];
    const equations = prepared ?? sampleEquations();
    prepared = undefined;
    restoredHeights.clear();
    if (rack) scroller.appendChild(rack);
    // Wait for local KaTeX faces only. The page-wide ready promise also
    // includes diagrams and unrelated UI, and can trigger a full eager render.
    let canMeasure = true;
    if ((samples.size || equations.size) && document.fonts) {
      // Flush once to discover any additional faces required by rare symbols.
      scroller.getBoundingClientRect();
      const loading = Array.from(document.fonts).filter(
        (face) => face.family.includes("KaTeX") && face.status === "loading",
      );
      const ready = Promise.all([fontLoad, ...loading.map((face) => face.loaded)]).then(
        ([loaded]) => loaded !== false,
      );
      let timer: number | undefined;
      try {
        canMeasure = await Promise.race([
          ready,
          new Promise<false>((resolve) => {
            timer = window.setTimeout(() => resolve(false), 160);
          }),
        ]);
      } catch {
        canMeasure = false;
      } finally {
        window.clearTimeout(timer);
      }
    }
    if (disposed) return [];
    // One batch of reads, then writes, before restoring the scroll position.
    for (const [key, dom] of samples) {
      const size = canMeasure ? measure(dom) : undefined;
      if (size) sizes.set(key, size);
    }
    const heights = canMeasure
      ? Array.from(equations, ([id, { sample, blocks }]) => {
          const display = sample.firstElementChild!;
          const height = display.getBoundingClientRect().height;
          return { id, height, blocks, fits: display.scrollWidth <= display.clientWidth };
        })
      : [];
    // Measure the shared font once. An em reservation scales with an explicit
    // font-size change even for equations that have never entered the viewport.
    const fontSize =
      rack && heights.length ? parseFloat(getComputedStyle(rack).fontSize) : 0;
    const layout = fontSize > 0 ? equationLayout() : "";
    rack?.remove();
    if (layout && displaySizes?.layout !== layout) displaySizes = { layout, heights: [] };
    for (const { id, height, blocks, fits } of heights) {
      if (!(height > 0)) continue;
      if (fits) displaySizes?.heights.push([id, height / fontSize]);
      // Preview controls float above the display and have no intrinsic height.
      const reservation = fontSize > 0 ? `${height / fontSize}em` : `${height}px`;
      for (const block of blocks) {
        // A source edit can invalidate the sample while fonts are loading.
        if (!block.hasAttribute("data-measure-equation")) continue;
        reserveEquation(block, reservation);
      }
    }
    for (const [key, dom, sample] of deferred) {
      if (!pending.has(dom)) continue;
      const size = sizes.get(key);
      if (size) {
        observe(dom, size);
        continue;
      }
      // Reuse the intrinsic tree if fonts timed out. Never cache an estimate
      // or transfer another formula's HTML, even for equal-width digits.
      if (!canMeasure && sample?.querySelector(".katex-html")) {
        dom.replaceChildren(...sample.childNodes);
      }
      if (dom.firstChild && dom.querySelector(".katex-html")) observe(dom);
      else show(dom);
    }
    rack = undefined;
    samples.clear();
    deferred.length = 0;
    const result: MathSizes = [];
    for (const entry of sizes) {
      if (result.length === MAX_SIZES) break;
      result.push(entry);
    }
    sizes.clear();
    return result;
  }

  return {
    view,
    mounted,
    beforeLayout,
    prime,
    beforeFirstLayout,
    onScroll(top: number) {
      if (observer && Math.abs(top - lastTop) > 48) {
        const now = performance.now();
        // A prolonged fling must still reveal formulas periodically.
        quietUntil = Math.min(now + 80, deadline);
      }
      lastTop = top;
    },
    prepare(markdown: string) {
      if (!defer || !document.fonts?.load || !/\$|\\\(/u.test(markdown)) return;
      // Start loading these bundled fonts before the Markdown parse.
      const faces = ["16px KaTeX_Main", "italic 16px KaTeX_Math"];
      if (markdown.includes("\\mathbb")) faces.push("16px KaTeX_AMS");
      if (markdown.includes("\\int") || markdown.includes("\\sum"))
        faces.push("16px KaTeX_Size1");
      if (markdown.includes("\\mathbf")) faces.push("bold 16px KaTeX_Main");
      fontLoad = Promise.all(faces.map((face) => document.fonts.load(face))).then(
        (matches) => matches.every((faces) => faces.length > 0),
        () => false,
      );
    },
    takeEquationSizes() {
      const result = displaySizes;
      displaySizes = undefined;
      return result;
    },
    restore(entries: MathSizes, equations?: EquationSizes) {
      if (equations?.heights.length && defer && equations.layout === equationLayout()) {
        for (const [key, height] of equations.heights) restoredHeights.set(key, height);
      }
      for (const [key, size] of entries) sizes.set(key, size);
    },
    destroy() {
      disposed = true;
      prepared = undefined;
      cancelWarmup?.();
      rack?.remove();
      rack = undefined;
      samples.clear();
      deferred.length = 0;
      observer?.disconnect();
      observer = undefined;
      window.clearTimeout(wake);
      entering.clear();
      offscreen.clear();
    },
  };
}
