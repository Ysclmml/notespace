export const LONG_DOCUMENT_LENGTH = 24_000;

export function usesBoundedViewport(length: number) {
  return (
    length >= LONG_DOCUMENT_LENGTH &&
    navigator.platform.startsWith("Mac") &&
    globalThis.CSS?.supports?.("font", "-apple-system-body") &&
    typeof SVGForeignObjectElement !== "undefined"
  );
}

// A parked WebKit viewport retains layout but no longer owns the document.
export function isActiveEditorSurface(element?: Element | null) {
  return !!element?.isConnected && !element.closest("[data-parked-visual]");
}

// WebKit can suspend both frame and timer delivery while a window is
// occluded. Settle once on the first available signal. No permanent window
// listener: visibility changes after a user has scrolled must do nothing.
export function scheduleInitialRestore(restore: () => void) {
  let pending = true;
  function cancel() {
    if (!pending) return;
    pending = false;
    window.cancelAnimationFrame(frame);
    window.clearTimeout(timer);
    document.removeEventListener("visibilitychange", onVisible);
  }
  function run() {
    if (!pending) return;
    cancel();
    restore();
  }
  function onVisible() {
    if (!document.hidden) run();
  }
  const timer = window.setTimeout(run, 160);
  const frame = window.requestAnimationFrame(run);
  document.addEventListener("visibilitychange", onVisible);
  return cancel;
}
