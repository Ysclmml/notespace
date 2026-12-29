import { reserveFenceHeight } from "./fenceHeight";
import {
  diagramForDisplay,
  flowchartPreview,
  type DiagramStyle,
} from "./diagramAppearance";
import { hasMermaidRender, renderMermaidSvg } from "./mermaidRenderer";

type MermaidSvgRenderer = (source: string) => Promise<string>;

interface LayoutJob {
  complete?: (svg: string) => void;
  fail?: (error: unknown) => void;
  finish?: () => void;
}

// This await must live outside the controller. Mermaid and the export cache can
// outlive a tab. Clearing the job callbacks detaches the entire view immediately.
async function runLayout(renderer: MermaidSvgRenderer, source: string, job: LayoutJob) {
  try {
    const svg = await renderer(source);
    job.complete?.(svg);
  } catch (error) {
    job.fail?.(error);
  } finally {
    job.finish?.();
  }
}

interface MermaidPreviewMessages {
  readonly renderFailed: string;
  readonly rendering: string;
}

const DEFAULT_MESSAGES: MermaidPreviewMessages = {
  renderFailed: "图表渲染失败",
  rendering: "正在渲染图表…",
};

interface MermaidPreviewController {
  readonly setStyle: (next: DiagramStyle) => void;
  readonly renderPreview: (language: string, source: string) => null | string;
  readonly onScroll: (top: number) => void;
  readonly onInteraction: () => void;
  readonly scheduleMount: (mount: () => void) => (() => void) | undefined;
  readonly sourceFor: (button: HTMLElement) => string | undefined;
  readonly dispose: () => void;
}

export function reserveDiagramHeight(block: HTMLElement, source: string) {
  const lines = source.split("\n", 24).length;
  // Participant rows and return arrows need more room than a flowchart.
  // Reserve it before visibility and never resize after SVG layout.
  const sequence = /^\s*sequenceDiagram\s/iu.test(source);
  // A left-to-right chain grows mostly in width. Reserve horizontal
  // scrolling space here, before the first paint, never after SVG mount.
  const lateral = /^\s*(?:flowchart|graph)\s+(?:LR|RL)\b/iu.test(source);
  const height = sequence
    ? Math.min(560, Math.max(274, lines * 39))
    : lateral
      ? Math.min(288, Math.max(160, lines * 14))
      : Math.min(560, Math.max(160, lines * 24));
  block.dataset.diagramHeight = `${height}px`;
  // Crepe removes the <pre> before mounting the preview. At the bottom of
  // a note, even one intervening layout can clamp scrollTop permanently.
  // Keep the outer box through that gap, including the preview's 4px padding
  // and 1px border on each edge. Source edits release both reservations.
  const previewHeight = height + 34;
  block.style.minHeight = `${previewHeight + 10}px`;
  reserveFenceHeight(block, `${previewHeight}px`);
}

// Crepe owns the language and source controls. Keep the extra action
// next to them and resolve its source from the *current* mounted canvas.
export function syncDiagramTools(
  button: HTMLButtonElement,
  language: string,
  readOnly: boolean,
  zoomLabel: string,
) {
  const diagram = language.toLowerCase() === "mermaid";
  if (button.disabled !== (diagram || readOnly)) button.disabled = diagram || readOnly;
  if (!diagram && !button.hasAttribute("data-fixed-language")) return;
  const tools = button.closest(".tools");
  if (!tools) return;
  const open = tools.querySelector(".visual-mermaid-preview__open");
  tools.toggleAttribute("data-diagram-tools", diagram);
  tools.closest(".milkdown-code-block")?.toggleAttribute("data-mermaid-block", diagram);
  if (!diagram) {
    button.removeAttribute("data-fixed-language");
    open?.remove();
    return;
  }
  if (!button.hasAttribute("data-fixed-language"))
    button.setAttribute("data-fixed-language", "");
  if (open) return;
  const group = tools.querySelector(".tools-button-group");
  if (!group) return;
  const zoom = document.createElement("button");
  zoom.className = "visual-mermaid-preview__open";
  zoom.type = "button";
  zoom.disabled = !tools
    .closest(".milkdown-code-block")
    ?.querySelector("[data-visual-mermaid-id]");
  zoom.title = zoomLabel;
  zoom.setAttribute("aria-label", zoomLabel);
  zoom.setAttribute("aria-haspopup", "dialog");
  zoom.innerHTML =
    '<svg aria-hidden="true" viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/></svg>';
  const label = document.createElement("span");
  label.textContent = zoomLabel;
  zoom.append(label);
  group.append(zoom);
}

function findPreview(root: HTMLElement, id: string): HTMLElement | null {
  return root.querySelector<HTMLElement>(`[data-visual-mermaid-preview-id="${id}"]`);
}

/**
 * Crepe gives each asynchronous preview invocation a new callback, so callback
 * identity cannot be used to reject an older render. This controller instead
 * returns a unique synchronous mount marker. Async work may only update that
 * marker; once a newer source replaces it, the older result becomes inert.
 */
export function createMermaidPreviewController(
  root: HTMLElement,
  isCancelled: () => boolean,
  renderSvg: MermaidSvgRenderer = renderMermaidSvg,
  messages: MermaidPreviewMessages = DEFAULT_MESSAGES,
  scroller?: HTMLElement,
  longDocument = false,
): MermaidPreviewController {
  let style: DiagramStyle = "engineering";
  const refresh = new WeakMap<Element, () => void>();
  let nextId = 1;
  let disposed = false;
  const sources = new WeakMap<HTMLElement, string>();
  const pendingMounts = new Set<() => void>();
  // Mermaid queues layout globally. Keep waiting work local so leaving a tab
  // can discard it, and never start a job for a replaced source marker.
  const queue = new Map<HTMLElement, { source: string; job: LayoutJob }>();
  const running = new Set<LayoutJob>();
  function drain() {
    for (const [marker, { source, job }] of queue) {
      if (running.size >= 2 || disposed || isCancelled()) return;
      queue.delete(marker);
      if (!root.contains(marker)) continue;
      running.add(job);
      job.finish = () => {
        running.delete(job);
        drain();
      };
      void runLayout(renderSvg, source, job);
    }
  }
  // Crepe mounts blocks ahead of the viewport. During a fling, don't queue
  // expensive Mermaid layout for every diagram crossed on the way.
  let lastTop = scroller?.scrollTop ?? 0;
  let lastScroll = 0;
  let quietUntil = 0;
  let wake: number | undefined;
  let mountFrame: number | undefined;
  const inactive = () =>
    longDocument &&
    scroller &&
    (scroller.ownerDocument.hidden || scroller.closest("[data-parked-visual]"));
  const deferred = new WeakMap<Element, () => void>();
  const visible = new Set<Element>();
  // Crepe cancels these callbacks on intersection exit or destruction.
  // Explicit selection still initializes an editable block immediately.
  const mounts = new Set<() => void>();
  // Leave a paint for the live CodeMirror view's own measurement. Starting
  // Mermaid in that same frame also forces layout of pending image updates.
  function afterMeasurement() {
    mountFrame = window.requestAnimationFrame(() => {
      mountFrame = undefined;
      wake = window.setTimeout(() => {
        wake = undefined;
        flushVisible();
      }, 0);
    });
  }
  const flushVisible = () => {
    if (
      disposed ||
      isCancelled() ||
      (!visible.size && !mounts.size) ||
      wake !== undefined ||
      mountFrame !== undefined ||
      inactive()
    )
      return;
    const delay = quietUntil - performance.now();
    if (delay > 0) {
      wake = window.setTimeout(() => {
        wake = undefined;
        flushVisible();
      }, delay);
      return;
    }
    for (const mount of mounts) {
      mounts.delete(mount);
      mount();
      // Each live fence schedules CodeMirror measurement for the next paint.
      // Let that measurement finish before mounting another queued fence.
      if (longDocument && !disposed) {
        afterMeasurement();
        return;
      }
    }
    for (const target of visible) {
      visible.delete(target);
      visibility?.unobserve(target);
      if (root.contains(target)) deferred.get(target)?.();
      deferred.delete(target);
      if (longDocument && visible.size && !disposed) {
        afterMeasurement();
        return;
      }
    }
  };
  const visibility =
    scroller && typeof IntersectionObserver !== "undefined"
      ? new IntersectionObserver(
          (entries) => {
            for (const entry of entries) {
              if (entry.isIntersecting) visible.add(entry.target);
              else visible.delete(entry.target);
            }
            flushVisible();
          },
          { root: scroller },
        )
      : undefined;

  const updateWhenMounted = (id: string, update: (preview: HTMLElement) => void): void => {
    if (disposed || isCancelled()) return;
    const mounted = findPreview(root, id);
    if (mounted) {
      update(mounted);
      return;
    }

    let settled = false;
    const observer = new MutationObserver(() => {
      if (disposed || isCancelled()) {
        stop();
        return;
      }
      const preview = findPreview(root, id);
      if (!preview) return;
      stop();
      update(preview);
    });
    const timeout = window.setTimeout(() => stop(), 5000);
    const stop = () => {
      if (settled) return;
      settled = true;
      observer.disconnect();
      window.clearTimeout(timeout);
      pendingMounts.delete(stop);
    };

    pendingMounts.add(stop);
    observer.observe(root, { childList: true, subtree: true });
    // Close the small gap between the first lookup and observer registration.
    const preview = findPreview(root, id);
    if (preview) {
      stop();
      update(preview);
    }
  };

  return {
    setStyle(next) {
      if (disposed || next === style) return;
      style = next;
      for (const preview of root.querySelectorAll("[data-visual-mermaid-preview-id]")) {
        if (!deferred.has(preview)) refresh.get(preview)?.();
      }
    },
    scheduleMount(mount) {
      if (disposed || isCancelled()) return;
      // Initial visible fences need no settling delay. Once scrolling starts,
      // a late intersection must join the same queue as earlier callbacks.
      if (
        (!longDocument || quietUntil === 0) &&
        !inactive() &&
        performance.now() >= quietUntil
      ) {
        mount();
        return;
      }
      mounts.add(mount);
      flushVisible();
      return () => mounts.delete(mount);
    },
    // Reuse the fling queue. Keystrokes only move a deadline, never create
    // per-block timers. A returning surface also wakes any parked previews.
    onInteraction() {
      quietUntil = performance.now() + 160;
      flushVisible();
    },
    onScroll(top) {
      const now = performance.now();
      const distance = Math.abs(top - lastTop);
      // Catch both large jumps and sustained movement on a high-refresh display.
      if (distance >= 48 || distance >= Math.max(4, (now - lastScroll) * 0.4)) {
        quietUntil = Math.max(quietUntil, now + 100);
      }
      lastScroll = now;
      lastTop = top;
    },
    renderPreview(language, source) {
      if (language.trim().toLowerCase() !== "mermaid") return null;

      const id = `mermaid-${nextId++}`;
      queueMicrotask(() =>
        updateWhenMounted(id, (preview) => {
          // Tie availability to this preview, not a descendant :has() rule.
          // WebKit otherwise restyles large documents on fence teardown.
          const block = preview.closest<HTMLElement>(".milkdown-code-block");
          const setReady = (ready: boolean) => {
            const button = block?.querySelector<HTMLButtonElement>(
              ".visual-mermaid-preview__open",
            );
            if (button) button.disabled = !ready;
          };
          setReady(false);
          const enqueue = () => {
            const requested = style;
            queue.set(preview, {
              source: flowchartPreview(source, requested),
              job: {
                complete(svg) {
                  if (
                    disposed ||
                    isCancelled() ||
                    !root.contains(preview) ||
                    (refresh.has(preview) && requested !== style)
                  )
                    return;
                  const canvas = document.createElement("div");
                  canvas.className = "visual-mermaid-preview__canvas";
                  // Each Mermaid SVG contains a stylesheet. Keep it local to the
                  // diagram so mounting or removing it doesn't restyle the document.
                  const shadow = canvas.attachShadow({ mode: "open" });
                  shadow.innerHTML = diagramForDisplay(source, svg, requested);
                  const drawing = shadow.querySelector("svg");
                  drawing?.setAttribute(
                    "part",
                    drawing.hasAttribute("data-sketch")
                      ? "diagram sketch"
                      : drawing.hasAttribute("data-paper")
                        ? "diagram adaptive"
                        : "diagram",
                  );

                  // Use the SVG's own dimensions, without a forced browser
                  // layout. Only the drawing scrolls when fitting a wide chart
                  // would reduce its 16px labels below 13px.
                  const box = drawing?.viewBox?.baseVal;
                  if (
                    box &&
                    box.width > 2 * box.height &&
                    box.height > 0 &&
                    drawing.classList.contains("flowchart")
                  ) {
                    drawing.style.minWidth = Math.round(box.width * 0.82) + "px";
                  }
                  const viewport = document.createElement("div");
                  viewport.className = "visual-mermaid-preview__viewport";
                  canvas.dataset.visualMermaidId = id;
                  sources.set(canvas, source);
                  viewport.append(canvas);
                  preview.className = "visual-mermaid-preview";
                  preview.replaceChildren(viewport);
                  setReady(true);
                },
                fail(error) {
                  if (
                    disposed ||
                    isCancelled() ||
                    !root.contains(preview) ||
                    (refresh.has(preview) && requested !== style)
                  )
                    return;
                  const title = document.createElement("strong");
                  title.textContent = messages.renderFailed;
                  const detail = document.createElement("span");
                  detail.textContent =
                    error instanceof Error ? error.message : messages.renderFailed;

                  preview.className =
                    "visual-mermaid-preview visual-mermaid-preview--error";
                  preview.replaceChildren(title, detail);
                  setReady(false);
                },
              },
            });
            drain();
          };
          if (flowchartPreview(source, style) !== source) refresh.set(preview, enqueue);
          const defer =
            visibility &&
            (performance.now() < quietUntil ||
              inactive() ||
              (longDocument && (mountFrame !== undefined || wake !== undefined))) &&
            !hasMermaidRender(flowchartPreview(source, style));
          if (block && defer && !block.dataset.diagramHeight)
            reserveDiagramHeight(block, source);
          // Only mounted previews and their SVG need the shared dimension.
          if (block?.dataset.diagramHeight)
            preview.style.setProperty(
              "--deferred-diagram-height",
              block.dataset.diagramHeight,
            );
          if (visibility && defer) {
            deferred.set(preview, enqueue);
            visibility.observe(preview);
          } else enqueue();
        }),
      );
      return `<section class="visual-mermaid-preview visual-mermaid-preview--loading" data-visual-mermaid-preview-id="${id}">${messages.rendering}</section>`;
    },
    sourceFor(button) {
      const canvas = button.matches(".visual-mermaid-preview__open")
        ? button
            .closest(".milkdown-code-block")
            ?.querySelector<HTMLElement>("[data-visual-mermaid-id]")
        : button;
      return canvas && !disposed && root.contains(canvas) ? sources.get(canvas) : undefined;
    },
    dispose() {
      disposed = true;
      mounts.clear();
      queue.clear();
      for (const job of running) {
        job.complete = job.fail = job.finish = undefined;
      }
      running.clear();
      visibility?.disconnect();
      visible.clear();
      window.clearTimeout(wake);
      if (mountFrame !== undefined) window.cancelAnimationFrame(mountFrame);
      for (const stop of pendingMounts) stop();
      pendingMounts.clear();
    },
  };
}
