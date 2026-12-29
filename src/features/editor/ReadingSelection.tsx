import { useLayoutEffect, useRef, type RefObject } from "react";
import { isActiveEditorSurface } from "./editorSurface";

export type ReadingAction = "copy" | "highlight" | "excerpt";

// A selection in a read-only ProseMirror is owned by the browser. Only
// measure its endpoints after a gesture, never while scrolling or dragging.
export function ReadingSelection({
  root,
  zh,
  canMark,
  onAction,
}: {
  root: RefObject<HTMLDivElement | null>;
  zh: boolean;
  canMark: boolean;
  onAction: (editor: HTMLElement, action: ReadingAction) => void;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const selected = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const pane = root.current,
      tools = bar.current;
    if (!pane || !tools) return;
    const hide = () => {
      if (tools.hidden) return;
      tools.hidden = true;
      selected.current = null;
    };
    const show = (event: PointerEvent | KeyboardEvent) => {
      if (
        "key" in event
          ? event.isComposing || !event.shiftKey
          : event.button > 0 || event.ctrlKey
      )
        return;
      hide();
      const selection = window.getSelection();
      if (!selection?.rangeCount || selection.isCollapsed || !isActiveEditorSurface(pane))
        return;
      const range = selection.getRangeAt(0);
      const origin =
        range.startContainer instanceof Element
          ? range.startContainer
          : range.startContainer.parentElement;
      const editor = origin?.closest<HTMLElement>(".ProseMirror");
      if (
        !editor ||
        !pane.contains(editor) ||
        !editor.contains(range.endContainer) ||
        origin?.closest(".cm-editor")
      )
        return;
      const first = range.cloneRange(),
        last = range.cloneRange();
      first.collapse(true);
      last.collapse(false);
      const start = first.getBoundingClientRect?.(),
        end = last.getBoundingClientRect?.();
      if (!start || !end || !(start.height || end.height)) return;
      const bounds = pane.getBoundingClientRect();
      tools.hidden = false;
      const width = tools.offsetWidth,
        height = tools.offsetHeight;
      const above = start.top - bounds.top - height - 6;
      const below = end.bottom - bounds.top + 6;
      const top = above >= 4 && above + height <= bounds.height - 4 ? above : below;
      if (top < 4 || top + height > bounds.height - 4 || width > bounds.width - 8) {
        hide();
        return;
      }
      const center = (top === above ? start.left : end.right) - bounds.left;
      tools.style.left =
        Math.max(4, Math.min(bounds.width - width - 4, center - width / 2)) + "px";
      tools.style.top = top + "px";
      selected.current = editor;
    };
    const close = (e: Event) => {
      if (!tools.contains(e.target as Node)) hide();
    };
    const dismiss = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.isComposing) hide();
    };
    const clear = () => {
      if (!tools.hidden && window.getSelection()?.isCollapsed) hide();
    };
    pane.addEventListener("pointerup", show);
    pane.addEventListener("keyup", show);
    pane.addEventListener("scroll", hide, { passive: true, capture: true });
    document.addEventListener("pointerdown", close, true);
    document.addEventListener("selectionchange", clear);
    document.addEventListener("keydown", dismiss);
    window.addEventListener("resize", hide);
    window.addEventListener("blur", hide);
    return () => {
      pane.removeEventListener("pointerup", show);
      pane.removeEventListener("keyup", show);
      pane.removeEventListener("scroll", hide, true);
      document.removeEventListener("pointerdown", close, true);
      document.removeEventListener("selectionchange", clear);
      document.removeEventListener("keydown", dismiss);
      window.removeEventListener("resize", hide);
      window.removeEventListener("blur", hide);
    };
  }, [root]);
  return (
    <div
      className="reading-tools"
      role="group"
      aria-label={zh ? "阅读选区" : "Reading selection"}
      ref={bar}
      hidden
      onMouseDown={(e) => e.preventDefault()}
    >
      {(["copy", "highlight", "excerpt"] as const).map(
        (action, index) =>
          (canMark || !index) && (
            <button
              key={action}
              type="button"
              onClick={(e) => {
                if (
                  e.ctrlKey ||
                  e.button !== 0 ||
                  !selected.current ||
                  !isActiveEditorSurface(selected.current)
                )
                  return;
                onAction(selected.current, action);
                if (bar.current) bar.current.hidden = true;
                selected.current = null;
              }}
            >
              {(zh ? ["复制", "划线", "摘录"] : ["Copy", "Highlight", "Excerpt"])[index]}
            </button>
          ),
      )}
    </div>
  );
}
