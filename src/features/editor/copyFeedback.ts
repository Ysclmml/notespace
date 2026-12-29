/** Keep clipboard feedback out of the editor DOM, selection and undo history. */
let timer: number | undefined;
let notice: HTMLDivElement | undefined;
let activeButton: HTMLElement | undefined;

export function showCopyResult(success: boolean, zh: boolean, button?: HTMLElement) {
  window.clearTimeout(timer);
  if (activeButton) delete activeButton.dataset.copyResult;
  const text = success ? (zh ? "已复制" : "Copied") : zh ? "复制失败" : "Copy failed";
  if (!notice?.isConnected) {
    notice = document.createElement("div");
    notice.className = "copy-feedback";
    notice.setAttribute("aria-live", "polite");
    notice.setAttribute("aria-atomic", "true");
    document.body.append(notice);
  }
  activeButton = button?.isConnected ? button : undefined;
  if (activeButton) activeButton.dataset.copyResult = text;
  notice.dataset.result = success ? "success" : "error";
  notice.toggleAttribute("data-inline", !!activeButton);
  notice.textContent = text;
  timer = window.setTimeout(
    () => {
      if (activeButton) delete activeButton.dataset.copyResult;
      activeButton = undefined;
      notice?.remove();
      notice = undefined;
    },
    success ? 1700 : 3000,
  );
}

export async function copyPlainText(value: string) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value);
    return;
  }
  const textarea = document.createElement("textarea");
  const focus = document.activeElement as HTMLElement | null;
  const selection = document.getSelection();
  const range = selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
  textarea.value = value;
  textarea.readOnly = true;
  textarea.style.cssText =
    "position:fixed;inset:0 auto auto 0;opacity:0;pointer-events:none";
  document.body.append(textarea);
  try {
    textarea.focus({ preventScroll: true });
    textarea.select();
    if (!document.execCommand?.("copy")) throw new Error("Clipboard write failed");
  } finally {
    textarea.remove();
    focus?.focus({ preventScroll: true });
    if (selection && range) {
      selection.removeAllRanges();
      selection.addRange(range);
    }
  }
}
