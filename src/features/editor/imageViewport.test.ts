import { expect, it, vi } from "vitest";
import { createImageViewport } from "./imageViewport";

it("releases parked illustrations and restores them without a new intersection", async () => {
  let dispatch: IntersectionObserverCallback;
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(fn: IntersectionObserverCallback) {
        dispatch = fn;
      }
      observe() {}
      disconnect() {}
      unobserve() {}
    },
  );
  vi.useFakeTimers();
  const slot = document.createElement("div");
  slot.className = "markdown-editor__surface-slot";
  const scroller = slot.appendChild(document.createElement("div"));
  const target = scroller.appendChild(document.createElement("img"));
  document.body.append(slot);
  const viewport = createImageViewport(scroller);
  const start = vi.fn();
  const release = vi.fn();
  const park = async (value: boolean) => {
    slot.toggleAttribute("data-parked-visual", value);
    await Promise.resolve();
  };
  try {
    viewport.observe(target, { start, release });
    dispatch!(
      [
        {
          target,
          isIntersecting: true,
          intersectionRatio: 1,
          time: 0,
          rootBounds: null,
          boundingClientRect: new DOMRect(),
          intersectionRect: new DOMRect(),
        },
      ],
      {} as IntersectionObserver,
    );
    expect(start).toHaveBeenCalledOnce();
    await park(true);
    vi.advanceTimersByTime(300);
    await park(false);
    vi.advanceTimersByTime(500);
    expect(release).not.toHaveBeenCalled();
    await park(true);
    vi.advanceTimersByTime(510);
    expect(release).toHaveBeenCalledOnce();
    viewport.resume();
    expect(start).toHaveBeenCalledOnce();
    await park(false);
    expect(start).toHaveBeenCalledTimes(2);
    viewport.suspend();
    expect(release).toHaveBeenCalledTimes(2);
    viewport.resume();
    expect(start).toHaveBeenCalledTimes(3);
    await park(true);
    viewport.destroy();
    vi.advanceTimersByTime(600);
    expect(release).toHaveBeenCalledTimes(3);
  } finally {
    viewport.destroy();
    slot.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it("reconnects only live slots after a sustained fling, including a suspended view", () => {
  let dispatch: IntersectionObserverCallback;
  const observed = new Set<Element>();
  const disconnect = vi.fn(() => observed.clear());
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(fn: IntersectionObserverCallback) {
        dispatch = fn;
      }
      observe(el: Element) {
        observed.add(el);
      }
      unobserve(el: Element) {
        observed.delete(el);
      }
      disconnect = disconnect;
      takeRecords() {
        return [];
      }
    },
  );
  vi.useFakeTimers();
  const scroller = document.body.appendChild(document.createElement("div"));
  const viewport = createImageViewport(scroller);
  const intersect = (target: Element) =>
    dispatch(
      [{ target, isIntersecting: true } as IntersectionObserverEntry],
      {} as IntersectionObserver,
    );
  const active = { start: vi.fn(), release: vi.fn() };
  const next = { start: vi.fn(), release: vi.fn() };
  const first = document.createElement("img"),
    removed = document.createElement("img"),
    inserted = document.createElement("img");
  try {
    viewport.observe(first, active);
    const remove = viewport.observe(removed, next);
    for (let i = 0; i < 254; i++) viewport.observe(document.createElement("img"), next);
    intersect(first);
    viewport.onScroll(500);
    expect(observed.size).toBe(256);
    intersect(removed);
    vi.advanceTimersByTime(20);
    viewport.onScroll(1000);
    expect(disconnect).toHaveBeenCalledOnce();
    remove();
    viewport.observe(inserted, next);
    intersect(inserted);
    expect(observed.size).toBe(0);
    expect(next.start).not.toHaveBeenCalled();
    expect(active.release).not.toHaveBeenCalled();
    viewport.suspend();
    vi.advanceTimersByTime(140);
    expect(active.release).toHaveBeenCalledOnce();
    expect(observed.size).toBe(0);
    viewport.resume();
    vi.advanceTimersByTime(40);
    expect(observed.size).toBe(256);
    expect(observed.has(removed)).toBe(false);
    expect(observed.has(inserted)).toBe(true);
    intersect(inserted);
    expect(active.start).toHaveBeenCalledOnce();
    expect(next.start).toHaveBeenCalledOnce();
    viewport.onScroll(1500);
    viewport.onScroll(2000);
    vi.advanceTimersByTime(130);
    expect(observed.size).toBe(256);
    viewport.onScroll(2500);
    viewport.onScroll(3000);
    viewport.destroy();
    vi.advanceTimersByTime(130);
    expect(observed.size).toBe(0);
    expect(next.release).toHaveBeenCalledOnce();
  } finally {
    viewport.destroy();
    scroller.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it("rechecks intersections after rapid scrolling before starting a delayed decode", () => {
  let dispatch: IntersectionObserverCallback;
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(fn: IntersectionObserverCallback) {
        dispatch = fn;
      }
      observe() {}
      disconnect() {}
      unobserve() {}
    },
  );
  vi.useFakeTimers();
  const scroller = document.body.appendChild(document.createElement("div"));
  const target = scroller.appendChild(document.createElement("img"));
  const viewport = createImageViewport(scroller);
  const start = vi.fn();
  const release = vi.fn();
  const intersect = (isIntersecting: boolean) =>
    dispatch(
      [
        {
          target,
          isIntersecting,
          intersectionRatio: isIntersecting ? 1 : 0,
          time: performance.now(),
          rootBounds: null,
          boundingClientRect: new DOMRect(),
          intersectionRect: new DOMRect(),
        },
      ],
      {} as IntersectionObserver,
    );
  try {
    viewport.observe(target, { start, release });
    viewport.onScroll(520);
    intersect(true);
    vi.advanceTimersByTime(85);
    expect(start).not.toHaveBeenCalled();
    viewport.onScroll(1040);
    vi.advanceTimersByTime(40);
    expect(start).not.toHaveBeenCalled();
    intersect(false);
    vi.advanceTimersByTime(90);
    expect(start).not.toHaveBeenCalled();
    intersect(true);
    vi.advanceTimersByTime(35);
    expect(start).toHaveBeenCalledOnce();
    intersect(false);
    expect(release).toHaveBeenCalledOnce();
    viewport.onScroll(1800);
    intersect(true);
    vi.advanceTimersByTime(85);
    viewport.destroy();
    vi.advanceTimersByTime(60);
    expect(start).toHaveBeenCalledOnce();
  } finally {
    viewport.destroy();
    scroller.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
