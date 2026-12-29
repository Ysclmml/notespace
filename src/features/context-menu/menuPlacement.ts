// Coordinates are relative to the window, including in a scrolling parent.
export function fitMenu(origin: number, size: number, limit: number) {
  return Math.max(8, Math.min(origin, limit - size - 8));
}

export function placeSubmenu(
  panel: HTMLElement,
  parent: DOMRect,
  row: DOMRect,
  left = parent.left,
  top = parent.top,
) {
  const { width, height } = panel.getBoundingClientRect();
  // Overlap only the parent's padding, so the pointer can cross without a gap.
  const right = left + parent.width - 5;
  const x = right + width <= window.innerWidth - 8 ? right : left - width + 5;
  panel.style.left = fitMenu(x, width, window.innerWidth) + "px";
  panel.style.top =
    fitMenu(top + row.top - parent.top - 6, height, window.innerHeight) + "px";
}
