// The rail lives in the scrolling pane, outside ProseMirror and the table's
// horizontal scroller. CSS sticky handles vertical motion without JS per frame.
export function trackTableTools(
  anchor: HTMLElement,
  rail: HTMLElement | null,
  scroller: HTMLElement,
  table: Element | null,
  root: HTMLElement | null,
  activeCell?: () => DOMRect | null,
) {
  const panel = anchor.querySelector<HTMLElement>('[role="group"], [role="dialog"]');
  const gap = 6;
  function position() {
    const width = scroller.clientWidth;
    const height = scroller.clientHeight;
    if (!height || !width) return;
    if (!table || !rail) {
      // The insertion grid has no table yet.
      anchor.style.setProperty("--table-panel-height", Math.max(0, height - 16) + "px");
      return;
    }
    const bounds = scroller.getBoundingClientRect();
    const rect = table.getBoundingClientRect();
    const edge = rect.right - bounds.left;
    const size = Math.max(18, Math.min(28, width - edge - 4));
    const x = Math.min(width - size - 2, edge + gap);
    const top = rect.top - bounds.top;
    rail.style.left = x + "px";
    rail.style.top = top + scroller.scrollTop + "px";
    rail.style.height = rect.height + "px";
    rail.style.width = Math.max(0, size) + "px";
    if (!panel) return;

    // Prefer the outside gutter, then space above the table. Clamp to the
    // editor viewport even when the header or the last row is clipped.
    const limit = Math.max(0, height - 2 * gap);
    const panelHeight = Math.min(limit, panel.offsetHeight);
    const panelWidth = panel.offsetWidth;
    const beside = x + size + gap + panelWidth + gap <= width;
    const y = Math.min(Math.max(top + 5, 11), top + rect.height - size);
    const above = top - gap - panelHeight;
    let px = beside
      ? x + size + gap
      : Math.max(gap, Math.min(edge, width - gap) - panelWidth);
    let py = Math.max(
      gap,
      Math.min(
        beside ? y : above >= gap ? above : y + size + gap,
        height - panelHeight - gap,
      ),
    );
    const cell = !beside && activeCell?.();
    if (cell) {
      const x1 = cell.left - bounds.left,
        x2 = cell.right - bounds.left,
        y1 = cell.top - bounds.top,
        y2 = cell.bottom - bounds.top;
      if (px < x2 && px + panelWidth > x1 && py < y2 && py + panelHeight > y1) {
        if (y1 >= panelHeight + 2 * gap) py = y1 - gap - panelHeight;
        else if (height - y2 >= panelHeight + 2 * gap) py = y2 + gap;
        else if (x1 >= panelWidth + 2 * gap) px = x1 - gap - panelWidth;
        else if (width - x2 >= panelWidth + 2 * gap) px = x2 + gap;
      }
    }
    panel.style.left = px + "px";
    panel.style.top = Math.max(gap, Math.min(py, height - panelHeight - gap)) + "px";
    anchor.style.setProperty("--table-panel-height", limit + "px");
  }
  position();
  const resize =
    typeof ResizeObserver === "undefined" ? null : new ResizeObserver(position);
  resize?.observe(scroller);
  if (panel) resize?.observe(panel);
  if (table) {
    resize?.observe(table);
    if (root) resize?.observe(root);
  }
  const intersection =
    table && rail && typeof IntersectionObserver !== "undefined"
      ? new IntersectionObserver(
          (entries) => {
            const entry = entries.at(-1);
            if (!entry) return;
            rail.hidden = !entry.isIntersecting;
            if (entry.isIntersecting) position();
          },
          { root: scroller },
        )
      : null;
  if (table) intersection?.observe(table);
  return () => {
    resize?.disconnect();
    intersection?.takeRecords?.();
    intersection?.disconnect();
    if (rail) rail.hidden = false;
  };
}
