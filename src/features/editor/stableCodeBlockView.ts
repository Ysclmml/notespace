import { nodeViewCtx } from "@milkdown/kit/core";
import { codeBlockSchema } from "@milkdown/kit/preset/commonmark";
import type { Node as ProseMirrorNode } from "@milkdown/kit/prose/model";
import type { NodeView } from "@milkdown/kit/prose/view";
import { $view } from "@milkdown/kit/utils";
import { clearFenceHeight, syncFenceHeight } from "./fenceHeight";
import { reserveDiagramHeight } from "./mermaidPreview";

// Use one observer per long editor, not one per off-screen fence. Detached
// fences do not need notifications and must not retain their old editor.
function fenceChanges(root: HTMLElement) {
  const handlers = new Map<HTMLElement, (mount: boolean) => void>();
  const observer = new MutationObserver((records) => {
    const changed = new Map<HTMLElement, boolean>();
    for (const record of records) {
      let target = record.target;
      while (target && target !== root) {
        if (target instanceof HTMLElement && handlers.has(target)) {
          const mount = target === record.target && record.type === "childList";
          changed.set(target, mount || changed.get(target) === true);
          break;
        }
        if (!target.parentNode) break;
        target = target.parentNode;
      }
    }
    for (const [dom, mount] of changed) handlers.get(dom)?.(mount);
  });
  return (dom: HTMLElement, handler: (mount: boolean) => void) => {
    if (!handlers.size) observer.observe(root, fenceOptions);
    handlers.set(dom, handler);
    return () => {
      handlers.delete(dom);
      if (!handlers.size) observer.disconnect();
    };
  };
}

const fenceOptions = {
  childList: true,
  subtree: true,
  characterData: true,
  attributes: true,
  attributeFilter: ["class"],
};

/** Keep the stock lazy NodeView, including its off-screen teardown. */
export function stabilizeCodeBlockView(
  native: NodeView,
  initialNode: ProseMirrorNode,
  longDocument = false,
  observe?: ReturnType<typeof fenceChanges>,
): NodeView {
  const dom = native.dom;
  if (!(dom instanceof HTMLElement)) return native;

  // An off-screen diagram starts as raw <pre> text. Reserve the same height
  // before the very first layout, not only after a fast scroll has ended.
  if (longDocument) {
    const language = String(initialNode.attrs.language).trim().toLowerCase();
    const source = initialNode.textContent;
    if (language === "mermaid") {
      reserveDiagramHeight(dom, source);
      dom.setAttribute("data-stable-placeholder", "");
    } else if (language === "latex" && source && source.length <= 512) {
      dom.setAttribute("data-measure-equation", "");
    } else if (
      language !== "latex" &&
      source &&
      source.length <= 4096 &&
      !source.endsWith("\n") &&
      !/[^\x20-\x7e\n]/u.test(source) &&
      source.split("\n").every((line) => line.length <= 32)
    ) {
      // Short unwrapped code has the same line boxes in <pre> and CM.
      dom.setAttribute("data-stable-placeholder", "code");
    }
  }
  let currentNode = initialNode;
  // Most long-document fences are destroyed without ever showing a live
  // editor. Do not allocate resize callbacks or read inline styles for them.
  let live: ReturnType<typeof trackFence> | undefined;
  const activate = () => (live ??= trackFence(dom, () => currentNode));
  const updateHeight = (mount: boolean) => {
    if (mount) syncFenceHeight(dom);
    if (!live && isPlaceholder(dom)) return;
    activate().updateHeight(mount);
  };
  const stop = observe ? observe(dom, updateHeight) : observeSingle(dom, updateHeight);
  if (!isPlaceholder(dom)) activate().observeContent();

  const update = native.update;
  native.update = (node, decorations, innerDecorations) => {
    if (!node.sameMarkup(currentNode) || !node.content.eq(currentNode.content)) {
      if (dom.dataset.diagramHeight) {
        delete dom.dataset.diagramHeight;
        dom.style.removeProperty("min-height");
      }
      clearFenceHeight(dom);
      dom.removeAttribute("data-stable-placeholder");
      dom.removeAttribute("data-measure-equation");
      live?.invalidate();
    }
    const accepted = update?.call(native, node, decorations, innerDecorations) ?? false;
    if (accepted) currentNode = node;
    live?.synchronizeHeight();
    return accepted;
  };
  const destroy = native.destroy;
  let disposed = false;
  native.destroy = () => {
    if (disposed) return;
    disposed = true;
    stop();
    live?.dispose();
    destroy?.call(native);
  };
  return native;
}

function isPlaceholder(dom: HTMLElement) {
  return (
    dom.firstElementChild?.classList.contains("milkdown-code-block-placeholder") === true
  );
}

function observeSingle(element: HTMLElement, update: (mount: boolean) => void) {
  const mutations = new MutationObserver((records) => {
    update(
      records.some((record) => record.target === element && record.type === "childList"),
    );
  });
  mutations.observe(element, fenceOptions);
  return () => mutations.disconnect();
}

function trackFence(dom: HTMLElement, node: () => ProseMirrorNode) {
  let measuredHeight: number | undefined;
  let measureFrame = 0;
  let holdingHeight = false;
  let destroyed = false;
  const originalStyle = {
    height: dom.style.height,
    boxSizing: dom.style.boxSizing,
    overflow: dom.style.overflow,
  };
  const restoreStyle = () => {
    if (!holdingHeight) return;
    holdingHeight = false;
    Object.assign(dom.style, originalStyle);
  };
  const loadingPreview = () => {
    const source = dom.querySelector(".codemirror-host");
    // Explicitly opening the editable source restores its natural height.
    if (source && !source.classList.contains("hidden")) return false;
    return (
      Boolean(dom.querySelector(".visual-mermaid-preview--loading")) ||
      (String(node().attrs.language ?? "")
        .trim()
        .toLowerCase() === "mermaid" &&
        !dom.querySelector(".visual-mermaid-preview:not(.visual-mermaid-preview--loading)"))
    );
  };
  const synchronizeHeight = () => {
    if (destroyed) return;
    const pending = isPlaceholder(dom);
    // The intrinsic code/math placeholders track typography changes in CSS.
    // An old pixel measurement would freeze them at the previous font size.
    if (
      pending &&
      (dom.dataset.stablePlaceholder === "math" || dom.dataset.stablePlaceholder === "code")
    ) {
      restoreStyle();
      return;
    }
    if (measuredHeight !== undefined && (pending || loadingPreview())) {
      holdingHeight = true;
      dom.style.boxSizing = "border-box";
      dom.style.height = `${measuredHeight}px`;
      // A long raw-code placeholder must not overflow its remembered space.
      dom.style.overflow = pending ? "clip" : originalStyle.overflow;
    } else {
      restoreStyle();
    }
  };
  const measure = () => {
    synchronizeHeight();
    if (destroyed || !dom.isConnected || isPlaceholder(dom)) return;
    // A fast pass can end with an unrendered diagram. Preserve its loading
    // height through off-screen teardown, but never replace a real measurement.
    if (
      loadingPreview() &&
      (measuredHeight !== undefined ||
        !dom.querySelector(".visual-mermaid-preview--loading"))
    )
      return;
    const { width, height } = dom.getBoundingClientRect();
    // Detached retained surfaces and placeholders are never new measurements.
    if (width > 0 && height > 0) {
      measuredHeight = height;
    }
  };
  // Most fences in a long document are just <pre> placeholders. Their
  // geometry is held by synchronizeHeight and needs no layout notifications.
  let resize: ResizeObserver | undefined;
  const observeContent = () => {
    if (destroyed || typeof ResizeObserver === "undefined") return;
    if (isPlaceholder(dom)) {
      resize?.disconnect();
      resize = undefined;
    } else if (!resize) {
      resize = new ResizeObserver(measure);
      resize.observe(dom);
    }
  };
  return {
    observeContent,
    synchronizeHeight,
    updateHeight(mount: boolean) {
      synchronizeHeight();
      if (mount) observeContent();
      if (typeof ResizeObserver === "undefined") measure();
    },
    invalidate() {
      measuredHeight = undefined;
      restoreStyle();
      window.cancelAnimationFrame(measureFrame);
      // An equal-height edit does not produce a ResizeObserver notification.
      measureFrame = window.requestAnimationFrame(measure);
    },
    dispose() {
      destroyed = true;
      resize?.disconnect();
      window.cancelAnimationFrame(measureFrame);
      restoreStyle();
    },
  };
}

// Capture this editor's registered stock factory. The shared codeBlockView.view
// property can already belong to another editor with different configuration.
export const stableCodeBlockView = $view(codeBlockSchema.node, (ctx) => {
  const nodeName = codeBlockSchema.node.type(ctx).name;
  const factory = ctx
    .get(nodeViewCtx)
    .slice()
    .reverse()
    .find(([name]) => name === nodeName)?.[1];
  if (!factory) throw new Error("Install the stock code-block view before its wrapper");
  let observe: ReturnType<typeof fenceChanges> | undefined;
  return (...args) => {
    const view = args[1];
    const long = (view.state?.doc.content.size ?? 0) >= 24_000;
    if (long && view.dom) observe ??= fenceChanges(view.dom);
    return stabilizeCodeBlockView(factory(...args), args[0], long, observe);
  };
});
