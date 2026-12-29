// WebKit can reveal an off-screen selection during ProseMirror's nested
// focus event even with preventScroll. Native dialog.close() can itself
// trigger that event. Protect only the synchronous focus transfer, using
// the position at dismissal, so subsequent scrolling or navigation wins.
export function restoreDialogFocus(
  target: Element | null,
  options?: { close?: () => void; focus?: () => void },
) {
  const element = target instanceof HTMLElement ? target : null;
  const viewport = element?.isConnected
    ? element.closest<HTMLElement>(".visual-markdown-editor, .cm-scroller")
    : null;
  const top = viewport?.scrollTop;
  const left = viewport?.scrollLeft;
  options?.close?.();
  if (element?.isConnected && !element.closest("[data-parked-visual]")) {
    if (options?.focus) options.focus();
    else element.focus({ preventScroll: true });
  }
  if (viewport?.isConnected) {
    if (top !== undefined && viewport.scrollTop !== top) viewport.scrollTop = top;
    if (left !== undefined && viewport.scrollLeft !== left) viewport.scrollLeft = left;
  }
}
