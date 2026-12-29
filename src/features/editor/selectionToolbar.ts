import type { EditorView } from "@milkdown/kit/prose/view";
import { getFormattingActionLabel } from "../shortcuts/labels";
import {
  formatShortcut,
  getPlatform,
  type FormattingAction,
  type ShortcutBindings,
} from "../shortcuts/shortcuts";

const actions = new Map<string, FormattingAction>([
  ["bold", "toggleBold"],
  ["italic", "toggleItalic"],
  ["strikethrough", "toggleStrike"],
  ["code", "toggleInlineCode"],
]);

// Only inspect Crepe's toolbar siblings. A descendant query on the editor root
// would walk the entire document before reaching the toolbar in a long note.
export function selectionToolbar(view: EditorView) {
  return Array.from(view.dom.parentElement?.children ?? []).find(
    (child): child is HTMLElement =>
      child instanceof HTMLElement && child.classList.contains("milkdown-toolbar"),
  );
}

export function labelSelectionToolbar(
  toolbar: HTMLElement,
  locale: "zh-CN" | "en-US",
  shortcuts: ShortcutBindings,
) {
  const zh = locale === "zh-CN";
  const labels: Record<string, string> = {
    latex: zh ? "行内公式" : "Inline math",
    link: zh ? "链接" : "Link",
    "bookmark-selection": zh
      ? "划线并加入书签（仅本机）"
      : "Highlight and bookmark locally",
  };
  for (const button of toolbar.querySelectorAll<HTMLButtonElement>(
    "button[data-toolbar-item]",
  )) {
    const key = button.dataset.toolbarItem!;
    const action = actions.get(key);
    const label = action ? getFormattingActionLabel(action, locale) : labels[key];
    if (!label) continue;
    button.removeAttribute("title");
    button.setAttribute("aria-label", label);
    button.dataset.hint = label;
    if (key === "bookmark-selection") button.dataset.caption = zh ? "划线" : "Highlight";
    if (key === "link") button.dataset.caption = zh ? "链接" : "Link";
    const binding = action && shortcuts[action];
    if (binding) {
      button.dataset.hintKey = formatShortcut(binding);
      button.setAttribute(
        "aria-keyshortcuts",
        binding.replace("Mod", getPlatform() === "mac" ? "Meta" : "Control"),
      );
    } else {
      delete button.dataset.hintKey;
      button.removeAttribute("aria-keyshortcuts");
    }
  }
}

// Crepe uses pointerdown (to preserve selection) and has no click handler.
// Keep primary presses intact and route keyboard/assistive clicks to the same commands.
export function bindSelectionToolbar(
  toolbar: HTMLElement,
  view: EditorView,
  run: (key: string) => void,
) {
  const available = () => !view.isDestroyed && view.editable && !view.composing;
  const guard = (event: PointerEvent) => {
    // A DOM selection used by a highlight can precede ProseMirror's selectionchange.
    if (event.button > 0 || event.ctrlKey || !available()) {
      event.stopPropagation();
      event.preventDefault();
    }
  };
  const activate = (event: MouseEvent) => {
    if (
      event.detail !== 0 ||
      event.button !== 0 ||
      event.ctrlKey ||
      !available() ||
      view.state.selection.empty
    )
      return;
    const button =
      event.target instanceof Element &&
      event.target.closest<HTMLButtonElement>("button[data-toolbar-item]");
    if (!button || button.disabled) return;
    event.preventDefault();
    view.focus();
    run(button.dataset.toolbarItem!);
  };
  // Let native selection proceed without a floating hit target under the pointer.
  // Crepe can publish one last position on its 20 ms throttle after pointerup.
  const host = view.dom.ownerDocument.defaultView!;
  let reveal: number | undefined;
  const detach = () => {
    host.removeEventListener("pointerup", finish, true);
    host.removeEventListener("pointercancel", finish, true);
    host.removeEventListener("blur", finish);
  };
  const finish = () => {
    detach();
    reveal = host.setTimeout(() => {
      delete toolbar.dataset.selecting;
    }, 40);
  };
  const startSelection = (event: PointerEvent) => {
    if (event.button !== 0 || event.ctrlKey || !available()) return;
    host.clearTimeout(reveal);
    delete toolbar.dataset.dismissed;
    toolbar.dataset.selecting = "true";
    host.addEventListener("pointerup", finish, true);
    host.addEventListener("pointercancel", finish, true);
    host.addEventListener("blur", finish);
  };

  // Observe only the floating element. Avoid reading selection geometry mid-drag.
  let offset = 0,
    shift = 0;
  const position = (place: { x: number }) => {
    if (!available() || toolbar.dataset.show !== "true") return 0;
    const selection = view.dom.ownerDocument.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) return 0;
    const range = selection.getRangeAt(0);
    if (!view.dom.contains(range.commonAncestorContainer)) return 0;
    const start = range.startContainer;
    const paragraph = (start instanceof Element ? start : start.parentElement)?.closest(
      "p",
    );
    const heading = paragraph?.previousElementSibling;
    if (!heading?.matches("h1,h2,h3,h4,h5,h6") || !view.dom.contains(heading)) return 0;
    const title = heading.getBoundingClientRect();
    const bar = toolbar.getBoundingClientRect();
    const top = bar.top - offset;
    if (top >= title.bottom || top + bar.height <= title.top) return 0;
    // The heading box spans the whole page, but its text often ends well
    // before the selection. Keep Crepe's anchor in that empty space.
    const label = range.cloneRange();
    label.selectNodeContents(heading);
    const text = label.getBoundingClientRect();
    const left = bar.left - shift;
    if (left >= text.right + 8 || left + bar.width <= text.left - 8) return 0;
    const bounds = view.dom.closest(".visual-markdown-editor")?.getBoundingClientRect();
    const nudge = text.right + 8 - left;
    // Stay above the selection while at least half the toolbar still overlaps
    // the original anchor. Avoid a large horizontal jump for a long heading.
    if (
      nudge < bar.width / 2 &&
      text.right + 8 + bar.width <= (bounds?.right ?? host.innerWidth) - 4
    ) {
      place.x = nudge;
      return 0;
    }
    // A collapsed endpoint avoids measuring a potentially huge text selection.
    const end = range.cloneRange();
    end.collapse(false);
    const below = end.getBoundingClientRect().bottom + 8;
    const above = title.top - bar.height - 6;
    const fitsAbove = above >= (bounds?.top ?? 0) + 4;
    const fitsBelow =
      below > title.bottom &&
      below + bar.height <= (bounds?.bottom ?? host.innerHeight) - 4;
    if (!fitsBelow) return fitsAbove ? above - top : 0;
    if (!fitsAbove) return below - top;
    // If the paragraph wraps, placing the bar immediately under the selected
    // line would cover the continuation. Only inspect the final block.
    const tail = range.endContainer;
    const last = (tail instanceof Element ? tail : tail.parentElement)?.closest("p");
    if (last && last.getBoundingClientRect().bottom > below) return above - top;
    return below - top < 3 * bar.height ? below - top : above - top;
  };
  const observer = new MutationObserver(() => {
    if (toolbar.dataset.selecting) return;
    // A local mark leaves the range intact. Don't let a delayed placement
    // bring the toolbar back until the range changes or a new drag starts.
    if (toolbar.dataset.dismissed && !view.isDestroyed) {
      const { from, to } = view.state.selection;
      if (toolbar.dataset.show === "true" && toolbar.dataset.dismissed === `${from}:${to}`)
        return;
      delete toolbar.dataset.dismissed;
    }
    const place = { x: 0 };
    const next = Math.round(position(place));
    const dx = Math.round(place.x);
    if (offset === next && shift === dx) return;
    offset = next;
    shift = dx;
    toolbar.style.translate = next || dx ? `${dx}px ${next}px` : "";
  });
  observer.observe(toolbar, { attributeFilter: ["style", "data-show", "data-selecting"] });
  view.dom.addEventListener("pointerdown", startSelection, true);
  toolbar.addEventListener("pointerdown", guard, true);
  toolbar.addEventListener("click", activate);
  return () => {
    observer.disconnect();
    view.dom.removeEventListener("pointerdown", startSelection, true);
    detach();
    host.clearTimeout(reveal);
    delete toolbar.dataset.selecting;
    delete toolbar.dataset.dismissed;
    if (offset || shift) toolbar.style.translate = "";
    toolbar.removeEventListener("pointerdown", guard, true);
    toolbar.removeEventListener("click", activate);
  };
}
