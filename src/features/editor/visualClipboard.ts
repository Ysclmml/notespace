import { isActiveEditorSurface } from "./editorSurface";
import { closeHistory } from "@milkdown/kit/prose/history";
import { Fragment, Slice, type Node as ProseNode } from "@milkdown/kit/prose/model";
import { TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";

import { markCopiedLinks, writeClipboardSelection } from "./copiedLinks";

export type PasteFormat = "auto" | "plain" | "markdown";
export type CopyFormat = "auto" | "plain" | "markdown";
export const pasteFormats = new WeakMap<Event, PasteFormat>();

// The editable root owns the model. Never copy the rendered toolbar, linked
// image error banners, diagram controls or formula accessibility duplicates.
const views = new WeakMap<HTMLElement, EditorView>();
export const clipboardView = (root: HTMLElement) => views.get(root);

function selected(view: EditorView) {
  const { state, dom } = view;
  const range = dom.ownerDocument.getSelection();
  if (
    range?.anchorNode &&
    range.focusNode &&
    !range.isCollapsed &&
    dom.contains(range.anchorNode) &&
    dom.contains(range.focusNode)
  ) {
    const anchor = view.posAtDOM(range.anchorNode, range.anchorOffset);
    const head = view.posAtDOM(range.focusNode, range.focusOffset);
    if (
      anchor >= 0 &&
      head >= 0 &&
      anchor !== head &&
      state.selection instanceof TextSelection &&
      (anchor !== state.selection.anchor || head !== state.selection.head)
    ) {
      return TextSelection.between(state.doc.resolve(anchor), state.doc.resolve(head));
    }
  }
  return state.selection;
}

function selectedPayload(view: EditorView, format: CopyFormat) {
  const selection = selected(view);
  if (selection.empty) return null;
  const slice = selection.content();
  if (format === "plain") {
    const text = slice.content.textBetween(0, slice.content.size, "\n", (node) => {
      switch (node.type.name) {
        case "image":
          return node.attrs.alt || node.attrs.src;
        case "math_inline":
          return node.attrs.value;
        case "html":
          return node.attrs.value === "<BR>" ? "\n" : node.attrs.value;
        case "hardbreak":
          return "\n";
        default:
          return "";
      }
    });
    return { text, html: "", selection };
  }
  const { text, dom } = view.serializeForClipboard(slice);
  const source = view.dom.closest<HTMLElement>("[data-document-id]")?.dataset.documentId;
  if (format === "auto" && dom.firstElementChild instanceof HTMLElement)
    markCopiedLinks(source, text, dom.firstElementChild);
  return {
    text,
    html: format === "auto" ? dom.innerHTML : markCopiedLinks(source, text),
    selection,
  };
}

function deleteCopied(view: EditorView, selection: ReturnType<typeof selected>) {
  if (!view.editable || view.composing || !isActiveEditorSurface(view.dom)) return false;
  const tr = closeHistory(view.state.tr)
    .setSelection(selection)
    .deleteSelection()
    .setMeta("uiEvent", "cut");
  view.dispatch(tr);
  return true;
}

export async function copyVisual(view: EditorView, format: CopyFormat, cut = false) {
  const { doc, selection } = view.state;
  const payload = selectedPayload(view, format);
  if (!payload || !payload.text || (cut && (!view.editable || view.composing)))
    return false;
  if (!(await writeClipboardSelection(payload.text, payload.html))) return false;
  if (!cut) return true;
  return (
    !view.isDestroyed &&
    view.state.doc === doc &&
    view.state.selection.eq(selection) &&
    selected(view).eq(payload.selection) &&
    deleteCopied(view, payload.selection)
  );
}

export function installVisualClipboard(view: EditorView) {
  views.set(view.dom, view);
  const copy = (event: ClipboardEvent) => {
    if (
      event.defaultPrevented ||
      !event.clipboardData ||
      (event.target instanceof Element &&
        event.target.closest(".cm-editor, input,textarea"))
    )
      return;
    const cut = event.type === "cut";
    if (cut && (!view.editable || view.composing)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    const payload = selectedPayload(view, "auto");
    if (!payload) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!payload.text && !payload.html) return;
    event.clipboardData.setData("text/plain", payload.text);
    event.clipboardData.setData("text/html", payload.html);
    if (cut) deleteCopied(view, payload.selection);
  };
  view.dom.addEventListener("copy", copy, true);
  view.dom.addEventListener("cut", copy, true);
  return () => {
    views.delete(view.dom);
    view.dom.removeEventListener("copy", copy, true);
    view.dom.removeEventListener("cut", copy, true);
  };
}

export function pasteVisualText(
  view: EditorView,
  text: string,
  format: PasteFormat,
  parse: (text: string) => ProseNode,
) {
  if (!text || !view.editable || view.composing) return false;
  const { schema, tr } = view.state;
  const value = text.replace(/\r\n?/g, "\n");
  if (format === "plain" && !value.includes("\n")) {
    view.dispatch(closeHistory(tr).insertText(value).setMeta("uiEvent", "paste"));
    return true;
  }
  const content =
    format === "plain"
      ? Fragment.fromArray(
          value
            .split("\n")
            .map((line) =>
              schema.nodes.paragraph!.create(null, line ? schema.text(line) : null),
            ),
        )
      : parse(value).content;
  if (!content.size) return false;
  // Open paragraph edges to join with surrounding prose. Never unwrap a list,
  // quote, heading, or code block just because it is first or last.
  const slice = new Slice(
    content,
    content.firstChild?.type.name === "paragraph" ? 1 : 0,
    content.lastChild?.type.name === "paragraph" ? 1 : 0,
  );
  const transaction = closeHistory(tr).replaceSelection(slice).setMeta("uiEvent", "paste");
  if (!transaction.docChanged) return false;
  view.dispatch(transaction);
  return true;
}
