import { EditorView } from "@codemirror/view";
import { markdownHeadingSlug, type OutlineItem } from "./outlineModel";

export function lastHeading(count: number, before: (i: number) => boolean) {
  let lo = 0,
    hi = count;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (before(mid)) lo = mid + 1;
    else hi = mid;
  }
  return Math.max(0, lo - 1);
}

function outlineSurface(host: HTMLElement, items: readonly OutlineItem[]) {
  const active =
    host.querySelector(".markdown-editor__surface-slot:not([hidden],[aria-hidden=true])") ??
    host;
  if (active === host && host.querySelector("[data-parked-visual]")) return null;
  const source = active.querySelector<HTMLElement>(
    ".markdown-editor__source-host .cm-editor",
  );
  const visual = source
    ? null
    : active.querySelector<HTMLElement>(".visual-markdown-editor .ProseMirror");
  const cm = source && EditorView.findFromDOM(source);
  const scroller = cm?.scrollDOM ?? visual?.closest<HTMLElement>(".visual-markdown-editor");
  if (!scroller || (!cm && !visual?.childElementCount)) return null;
  // A restored or newly edited document may be at its end. In that case
  // the last heading is already known. Defer scanning thousands of DOM
  // nodes until geometry is needed, once per binding.
  function collectHeadings() {
    const nodes = visual?.querySelectorAll<HTMLElement>(
      ":scope > h1,:scope > h2,:scope > h3,:scope > h4,:scope > h5,:scope > h6",
    );
    // Extra rendered titles (e.g. Setext) must not shift subsequent ATX indices.
    let headings: NodeListOf<HTMLElement> | HTMLElement[] | undefined = nodes;
    if (nodes && nodes.length > items.length) {
      const aligned: HTMLElement[] = [];
      for (const node of nodes) {
        const item = items[aligned.length];
        if (!item) break;
        if (
          item.level === Number(node.tagName.slice(1)) &&
          markdownHeadingSlug(item.title) === markdownHeadingSlug(node.textContent ?? "")
        )
          aligned.push(node);
      }
      if (aligned.length === items.length) headings = aligned;
    }
    return headings;
  }
  let cached: ReturnType<typeof collectHeadings>;
  const current = (top: number, height: number, previous = -1) => {
    const inset = Math.min(72, height / 4);
    const bottom = top > 0 && top + height >= scroller.scrollHeight - 1;
    if (bottom) return items.length - 1;
    if (cm) {
      const line = cm.state.doc.lineAt(
        cm.lineBlockAtHeight(Math.max(0, top + inset - cm.documentPadding.top)).from,
      ).number;
      return lastHeading(items.length, (i) => items[i]!.line <= line);
    }
    const headings = (cached ??= collectHeadings());
    if (headings?.length) {
      const y = scroller.getBoundingClientRect().top + inset;
      const count = Math.min(items.length, headings.length);
      const before = (i: number) => headings[i]!.getBoundingClientRect().top <= y;
      if (
        previous >= 0 &&
        previous < count &&
        (previous === 0 || before(previous)) &&
        (previous === count - 1 || !before(previous + 1))
      )
        return previous;
      return lastHeading(count, before);
    }
    return -1;
  };
  return { scroller, visual, current };
}

// Explicit bookmark actions sample once. No scroll observer outside Outline.
export function visibleHeadingIndex(host: HTMLElement, items: readonly OutlineItem[]) {
  if (!items.length) return -1;
  const surface = outlineSurface(host, items);
  if (!surface) return -1;
  const { scroller, current } = surface;
  return current(scroller.scrollTop, scroller.clientHeight);
}

// Only observe the mounted surface in the active group. The callback owns
// the sidebar and must never move or focus a document.
export function followOutline(
  host: HTMLElement,
  items: readonly OutlineItem[],
  highlight: (index: number) => void,
) {
  let frame = 0;
  let detach: (() => void) | undefined;
  const bind = () => {
    const surface = outlineSurface(host, items);
    if (!surface) return false;
    const { scroller, visual, current } = surface;
    let previous = -1;
    const long = items.length > 100;
    let nextSample = 0;
    let sampledTop = 0;
    let lastScroll = -Infinity;
    let timer: number | undefined;
    const mark = (index: number) => {
      if (index === previous) return;
      previous = index;
      highlight(index);
    };
    const update = () => {
      frame = 0;
      if (!scroller.isConnected || scroller.closest("[data-parked-visual]")) return;
      // On long notes sample live geometry at most every 80 ms. A final
      // trailing frame reads the actual viewport, even after a large jump.
      const height = scroller.clientHeight;
      const top = scroller.scrollTop;
      if (long) {
        const now = performance.now();
        const fast = height > 0 && Math.abs(top - sampledTop) > height;
        sampledTop = top;
        nextSample = now + 80;
        // Repositioning a long sidebar paints a new set of rows. Skip the
        // intermediate screens of a fling, then sample the final viewport
        // even when there are no further scroll events.
        // Skip initial jumps during a cold edit too. A restored position
        // at the end already identifies the last row without a heading scan.
        if (
          fast &&
          (now - lastScroll < 32 ||
            (previous < 0 && top + height < scroller.scrollHeight - 1))
        ) {
          schedule();
          return;
        }
      }
      const index = current(top, height, previous);
      if (index >= 0) mark(index);
    };
    const schedule = () => {
      if (frame || timer !== undefined) return;
      const wait = nextSample - performance.now();
      if (wait > 0) {
        timer = window.setTimeout(() => {
          timer = undefined;
          frame = requestAnimationFrame(update);
        }, wait);
      } else frame = requestAnimationFrame(update);
    };
    const resize =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : null;
    resize?.observe(scroller);
    if (visual) resize?.observe(visual);
    const onScroll = () => {
      if (long) lastScroll = performance.now();
      schedule();
    };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    schedule();
    detach = () => {
      scroller.removeEventListener("scroll", onScroll);
      resize?.disconnect();
      window.clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
    return true;
  };
  // Milkdown creates its DOM asynchronously. Stop observing mutations once ready.
  const observer = new MutationObserver(() => {
    if (bind()) observer.disconnect();
  });
  if (!bind()) observer.observe(host, { childList: true, subtree: true });
  return () => {
    observer.disconnect();
    detach?.();
  };
}
