import type { Node as ProseMirrorNode } from "@milkdown/kit/prose/model";
import { isActiveEditorSurface } from "./editorSurface";
import { markdownImagePath } from "./imageSource";

// Only independent illustrations in image-heavy notes get a stable preview
// slot. Inline icons, lists, tables and ordinary notes retain natural sizing.
function denseIllustrations(doc: ProseMirrorNode, path: string) {
  const images = new Set<ProseMirrorNode>();
  for (const block of doc.content.content) {
    if (block.type.name !== "paragraph" || block.childCount !== 1) continue;
    const image = block.firstChild!;
    if (
      image.type.name === "image" &&
      !image.marks.length &&
      markdownImagePath(path, String(image.attrs.src ?? ""))
    ) {
      images.add(image);
    }
  }
  return images.size >= 64 ? new WeakSet(images) : undefined;
}

interface Slot {
  start: () => void;
  release: () => void;
}

// One observer per mounted view. Never read geometry in the scroll handler.
// A native lazy img still holds its decoded surface after scrolling away,
// and assigning its src already requires an asset grant in Tauri.
export function createImageViewport(scroller: HTMLElement) {
  let illustrations: WeakSet<ProseMirrorNode> | undefined;
  let observer: IntersectionObserver | undefined;
  const slots = new Map<Element, Slot>();
  const pending = new Set<Element>();
  const active = new Set<Element>();
  let parking: MutationObserver | undefined;
  let releaseTimer: number | undefined;
  let timer: number | undefined;
  let settleFrame: number | undefined;
  let paused = false;
  let lastTop = 0;
  let quietUntil = 0;
  function cancelPending() {
    window.clearTimeout(timer);
    window.clearTimeout(releaseTimer);
    if (settleFrame !== undefined) window.cancelAnimationFrame(settleFrame);
    settleFrame = undefined;
    timer = releaseTimer = undefined;
  }
  function suspend() {
    cancelPending();
    // WebKit keeps reporting intersections in the clipped retained surface.
    // Revoke outstanding loads as well as decoded images. The fixed slots
    // stay in place and may not receive another intersection on return.
    for (const el of active) {
      slots.get(el)?.release();
      pending.add(el);
    }
    active.clear();
  }
  function flush(afterPaint = false) {
    if (
      (!paused && !pending.size) ||
      timer !== undefined ||
      settleFrame !== undefined ||
      document.hidden ||
      !isActiveEditorSurface(scroller)
    )
      return;
    const wait = quietUntil - performance.now();
    if (wait > 0) {
      timer = window.setTimeout(() => {
        timer = undefined;
        flush();
      }, wait);
      return;
    }
    // An overdue timer can run before WebKit delivers the next scroll and
    // intersection changes. Give that frame a chance to drop stale requests
    // before granting or decoding any images. Initial loads stay immediate.
    if (quietUntil && !afterPaint) {
      settleFrame = window.requestAnimationFrame(() => {
        settleFrame = undefined;
        timer = window.setTimeout(() => {
          timer = undefined;
          flush(true);
        }, 0);
      });
      return;
    }
    quietUntil = 0;
    if (paused && observer) {
      paused = false;
      pending.clear();
      // A fresh observation delivers the actual nearby set, including any
      // images inserted, moved or re-bound while the viewport was moving.
      for (const el of slots.keys()) observer.observe(el);
      return;
    }
    for (const el of pending) {
      pending.delete(el);
      if (active.has(el)) continue;
      active.add(el);
      slots.get(el)?.start();
    }
  }
  function intersect(entries: IntersectionObserverEntry[]) {
    if (paused) return;
    for (const { target, isIntersecting } of entries) {
      const slot = slots.get(target);
      if (!slot) continue;
      if (isIntersecting) pending.add(target);
      else {
        pending.delete(target);
        if (active.delete(target)) slot.release();
      }
    }
    flush();
  }
  return {
    prepare(doc: ProseMirrorNode, path: string) {
      if (typeof IntersectionObserver !== "undefined")
        illustrations = denseIllustrations(doc, path);
    },
    includes(node: ProseMirrorNode) {
      return illustrations?.has(node);
    },
    observe(el: HTMLElement, slot: Slot) {
      if (!observer) {
        const surface = scroller.closest(".markdown-editor__surface-slot");
        if (surface) {
          parking = new MutationObserver(() => {
            // A quick source peek shouldn't force another asset grant and decode.
            window.clearTimeout(releaseTimer);
            if (isActiveEditorSurface(scroller)) flush();
            else releaseTimer = window.setTimeout(suspend, 500);
          });
          parking.observe(surface, { attributeFilter: ["data-parked-visual"] });
        }
        observer = new IntersectionObserver(intersect, {
          root: scroller,
          rootMargin: "800px 0px",
        });
      }
      slots.set(el, slot);
      if (!paused) observer.observe(el);
      return () => {
        observer?.unobserve(el);
        pending.delete(el);
        if (active.delete(el)) slot.release();
        slots.delete(el);
      };
    },
    onScroll(top: number) {
      if (!observer) return;
      if (Math.abs(top - lastTop) > 48) {
        const now = performance.now();
        const continuous = now < quietUntil;
        quietUntil = now + 85;
        // WebKit computes intersections for every observed figure on every
        // frame, even when no new decode is allowed. Keep the current small
        // set alive until a sustained fling stops. A single jump or a small
        // note should never pay for re-registering all the targets.
        if (continuous && !paused && slots.size >= 256) {
          paused = true;
          observer.disconnect();
          observer.takeRecords();
          pending.clear();
          flush();
        }
      }
      lastTop = top;
    },
    suspend,
    resume() {
      if (observer) flush();
    },
    destroy() {
      parking?.disconnect();
      observer?.disconnect();
      observer = undefined;
      parking = undefined;
      cancelPending();
      for (const el of active) slots.get(el)?.release();
      slots.clear();
      pending.clear();
      active.clear();
    },
  };
}
