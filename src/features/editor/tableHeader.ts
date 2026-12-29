// The local horizontal scroller is the nearest sticky ancestor. Move the
// real header within it so resizing, selection and horizontal scrolling keep
// the same columns. Never clone editable nodes or set either scroll offset.
function createHeaders(root: HTMLElement) {
  const visible = new Set<HTMLDivElement>();
  let frame = 0;
  function update() {
    frame = 0;
    const top = root.getBoundingClientRect().top + root.clientTop;
    const limit = root.clientHeight / 3;
    const changes: Array<[HTMLDivElement, number]> = [];
    for (const box of visible) {
      const header = box.querySelector("th");
      const row = header?.parentElement;
      if (!row) continue;
      const rect = box.getBoundingClientRect();
      const height = row.getBoundingClientRect().height;
      const y =
        height > limit ? 0 : Math.max(0, Math.min(top - rect.top, rect.height - height));
      changes.push([box, y]);
    }
    for (const [box, y] of changes) {
      if (y > 0) box.style.setProperty("--header-offset", y + "px");
      else box.style.removeProperty("--header-offset");
    }
  }
  function schedule() {
    if (!frame && visible.size) frame = requestAnimationFrame(update);
  }
  const resize =
    typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : null;
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const box = entry.target as HTMLDivElement;
        if (entry.isIntersecting) {
          visible.add(box);
          resize?.observe(box);
        } else {
          visible.delete(box);
          resize?.unobserve(box);
          box.style.removeProperty("--header-offset");
        }
      }
      schedule();
    },
    { root },
  );
  root.addEventListener("scroll", schedule, { passive: true });
  resize?.observe(root);
  let count = 0;
  return (box: HTMLDivElement) => {
    count++;
    observer.observe(box);
    return () => {
      observer.unobserve(box);
      resize?.unobserve(box);
      visible.delete(box);
      box.style.removeProperty("--header-offset");
      if (--count) return;
      root.removeEventListener("scroll", schedule);
      cancelAnimationFrame(frame);
      observer.disconnect();
      resize?.disconnect();
      headers.delete(root);
    };
  };
}

const headers = new WeakMap<HTMLElement, ReturnType<typeof createHeaders>>();
export function watchTableHeader(box: HTMLDivElement) {
  const root = box.closest<HTMLElement>(".visual-markdown-editor");
  if (!root || typeof IntersectionObserver === "undefined") return;
  let observe = headers.get(root);
  if (!observe) {
    observe = createHeaders(root);
    headers.set(root, observe);
  }
  return observe(box);
}
