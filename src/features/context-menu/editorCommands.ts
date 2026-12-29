import { isActiveEditorSurface } from "../editor/editorSurface";
import {
  clipboardView,
  copyVisual,
  pasteFormats,
  type PasteFormat,
} from "../editor/visualClipboard";
import { EditorView as CodeMirror } from "@codemirror/view";
import { INSERT_LOCAL_IMAGE } from "../editor/clipboardImage";
import { markCopiedLinks, writeClipboardSelection } from "../editor/copiedLinks";
import {
  copyLoadedImage,
  imageMarkdownReference,
  resolveImageActionTarget,
  type ImageActionCommand,
} from "../image-actions/imageActions";

export type EditorContextMenuCommand =
  | ImageActionCommand
  | "undo"
  | "redo"
  | "cut"
  | "copy"
  | "paste"
  | "copyMarkdown"
  | "copyPlain"
  | "pasteMarkdown"
  | "pastePlain"
  | "selectAll"
  | "openLink"
  | "openLinkNewTab"
  | "copyLink"
  | "paragraph"
  | "heading1"
  | "heading2"
  | "heading3"
  | "heading4"
  | "heading5"
  | "heading6"
  | "blockquote"
  | "bulletList"
  | "orderedList"
  | "taskList"
  | "toggleBold"
  | "toggleItalic"
  | "toggleStrike"
  | "toggleInlineCode"
  | "clearFormatting"
  | "codeBlock"
  | "horizontalRule"
  | "insertTable"
  | "insertLocalImage"
  | "addRowBefore"
  | "addRowAfter"
  | "deleteRow"
  | "addColumnBefore"
  | "addColumnAfter"
  | "deleteColumn"
  | "deleteTable";

export const VISUAL_EDITOR_COMMAND_EVENT = "markdown-workspace:editor-command";

export interface VisualEditorCommandDetail {
  readonly command: Exclude<
    EditorContextMenuCommand,
    | "undo"
    | "redo"
    | "cut"
    | "copy"
    | "paste"
    | "copyMarkdown"
    | "copyPlain"
    | "pasteMarkdown"
    | "pastePlain"
    | "insertLocalImage"
    | "selectAll"
    | "openLink"
    | "openLinkNewTab"
    | "copyLink"
    | "previewImage"
    | "copyImage"
    | "copyImageAddress"
    | "copyImageMarkdown"
    | "revealImage"
    | "editMermaidSource"
  >;
  readonly target?: EventTarget | null;
}

export interface ContextMenuLink {
  readonly element: HTMLAnchorElement;
  readonly href: string;
}

type TextControl = HTMLInputElement | HTMLTextAreaElement;

function isTextControl(target: HTMLElement): target is TextControl {
  return target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement;
}

function isTextSurface(target: HTMLElement): boolean {
  return (
    isTextControl(target) ||
    target.isContentEditable ||
    target.contentEditable === "true" ||
    target.matches(
      '[contenteditable="true"], [contenteditable=""], [contenteditable="false"], .cm-content',
    )
  );
}

function isCodeMirrorContent(target: HTMLElement): boolean {
  return target.matches(".cm-content");
}

export function resolveEditorTarget(target?: EventTarget | null): HTMLElement | null {
  const element =
    target instanceof HTMLElement
      ? target
      : target instanceof Node
        ? target.parentElement
        : null;
  const candidate = element?.closest<HTMLElement>(
    'input, textarea, [contenteditable="true"], [contenteditable=""], [contenteditable="false"], .cm-content',
  );
  if (candidate && isTextSurface(candidate)) return candidate;
  if (element && isTextSurface(element)) return element;

  return document.activeElement instanceof HTMLElement &&
    isTextSurface(document.activeElement)
    ? document.activeElement
    : null;
}

function targetElement(target?: EventTarget | null): HTMLElement | null {
  return target instanceof HTMLElement
    ? target
    : target instanceof Node
      ? target.parentElement
      : null;
}

export function isVisualMarkdownTarget(target?: EventTarget | null): boolean {
  return Boolean(targetElement(target)?.closest(".ProseMirror"));
}

function dispatchVisualEditorCommand(
  command: VisualEditorCommandDetail["command"],
  target?: EventTarget | null,
): boolean {
  const surface = targetElement(target)?.closest<HTMLElement>(".ProseMirror");
  if (!surface) return false;
  if (command !== "editImage") surface.focus();
  const event = new CustomEvent<VisualEditorCommandDetail>(VISUAL_EDITOR_COMMAND_EVENT, {
    bubbles: true,
    cancelable: true,
    detail: { command, target },
  });
  surface.dispatchEvent(event);
  // The visual editor only cancels a command event after the corresponding
  // ProseMirror command has actually handled it.  Merely finding a
  // `.ProseMirror` element is not enough: table-only commands, for example,
  // must report false when the selection is outside a table.
  return event.defaultPrevented;
}

export function resolveContextMenuLink(
  target?: EventTarget | null,
): ContextMenuLink | null {
  const anchor = targetElement(target)?.closest<HTMLAnchorElement>("a[href]");
  const href = anchor?.getAttribute("href")?.trim();
  return anchor && href ? { element: anchor, href } : null;
}

export function isReadOnlyCodeTarget(target?: EventTarget | null): boolean {
  return Boolean(
    targetElement(target)?.closest('.code-file-preview[data-editable="false"]'),
  );
}

export function isWritableEditorTarget(target?: EventTarget | null): boolean {
  if (isReadOnlyCodeTarget(target)) return false;
  const editor = resolveEditorTarget(target);
  if (!editor || editor.closest("[data-parked-visual]")) return false;
  if (isTextControl(editor)) return !editor.disabled && !editor.readOnly;
  if (editor.matches('[contenteditable="false"],[aria-readonly="true"]')) return false;
  if (editor.matches(".cm-content")) return editor.contentEditable !== "false";
  return (
    editor.isContentEditable ||
    editor.contentEditable === "true" ||
    editor.matches('[contenteditable="true"],[contenteditable=""]')
  );
}

function textControlSelection(target: TextControl): {
  end: number;
  start: number;
  text: string;
} | null {
  const start = target.selectionStart;
  const end = target.selectionEnd;
  if (start === null || end === null) return null;
  return { start, end, text: target.value.slice(start, end) };
}

function selectionInside(target: HTMLElement): Selection | null {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  return target.contains(range.commonAncestorContainer) ? selection : null;
}

function dispatchInput(target: HTMLElement, inputType: string, data: string | null): void {
  const event =
    typeof InputEvent === "function"
      ? new InputEvent("input", { bubbles: true, data, inputType })
      : new Event("input", { bubbles: true });
  target.dispatchEvent(event);
}

function execCommand(command: string, value?: string): boolean {
  const editableDocument = document as Document & {
    execCommand?: (commandId: string, showUI?: boolean, value?: string) => boolean;
  };
  if (typeof editableDocument.execCommand !== "function") return false;

  try {
    return editableDocument.execCommand(command, false, value);
  } catch {
    return false;
  }
}

async function writeClipboard(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard?.writeText) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function historyCommand(target: HTMLElement, command: "undo" | "redo"): boolean {
  target.focus();
  const keyEvent = new KeyboardEvent("keydown", {
    bubbles: true,
    cancelable: true,
    key: "z",
    metaKey: true,
    shiftKey: command === "redo",
  });
  if (!target.dispatchEvent(keyEvent) || keyEvent.defaultPrevented) return true;
  return execCommand(command);
}

function activateLink(link: ContextMenuLink, newTab: boolean): boolean {
  link.element.dispatchEvent(
    new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      button: 0,
      metaKey: newTab,
      ctrlKey: newTab,
    }),
  );
  return true;
}

async function readClipboard(): Promise<string | null> {
  try {
    if (!navigator.clipboard?.readText) return null;
    return await navigator.clipboard.readText();
  } catch {
    return null;
  }
}

async function readPayload(rich: boolean) {
  if (rich && navigator.clipboard?.read) {
    try {
      const items = await navigator.clipboard.read();
      const item = items.find(
        (v) => v.types.includes("text/html") || v.types.includes("text/plain"),
      );
      if (!item) return { text: null, html: "" };
      const read = async (type: string) =>
        item.types.includes(type) ? (await item.getType(type)).text() : "";
      const [text, html] = await Promise.all([read("text/plain"), read("text/html")]);
      if (
        items.some((i) => i.types.some((t) => t.startsWith("image/"))) &&
        !text.trim() &&
        /<img\b/i.test(html)
      )
        return { text: null, html: "" };
      return { text, html };
    } catch {
      // Restricted WebViews may still expose text or their native paste action.
    }
  }
  return { text: await readClipboard(), html: "" };
}

async function copy(target: HTMLElement): Promise<boolean> {
  const selected = isTextControl(target)
    ? textControlSelection(target)?.text
    : selectionInside(target)?.toString();
  if (selected && (await writeClipboard(selected))) return true;

  target.focus();
  return execCommand("copy");
}

async function cut(target: HTMLElement): Promise<boolean> {
  if (!target.isConnected || !isWritableEditorTarget(target)) return false;
  if (isTextControl(target)) {
    const selection = textControlSelection(target);
    if (!selection || selection.start === selection.end) return false;
    const original = target.value;
    const copied = await writeClipboard(selection.text);
    if (
      !target.isConnected ||
      !isWritableEditorTarget(target) ||
      target.value !== original ||
      target.selectionStart !== selection.start ||
      target.selectionEnd !== selection.end
    )
      return false;
    if (!copied) {
      target.focus({ preventScroll: true });
      return execCommand("cut");
    }

    target.setRangeText("", selection.start, selection.end, "end");
    dispatchInput(target, "deleteByCut", null);
    return true;
  }

  const selection = selectionInside(target);
  const text = selection?.toString() ?? "";
  if (!selection || selection.isCollapsed || !text) return false;
  const original = selection.getRangeAt(0).cloneRange();
  const copied = await writeClipboard(text);
  if (
    !target.isConnected ||
    !isWritableEditorTarget(target) ||
    !sameRange(target, original) ||
    selection.toString() !== text
  )
    return false;
  if (!copied) {
    target.focus({ preventScroll: true });
    return execCommand("cut");
  }

  target.focus({ preventScroll: true });
  if (!sameRange(target, original)) return false;
  if (execCommand("delete")) return true;
  if (target.matches(".ProseMirror,.cm-content")) return false;

  const range = selection.getRangeAt(0);
  range.deleteContents();
  selection.removeAllRanges();
  selection.addRange(range);
  dispatchInput(target, "deleteByCut", null);
  return true;
}

function insertContentEditableText(target: HTMLElement, text: string): boolean {
  if (!text) return false;
  target.focus();
  if (execCommand("insertText", text)) return true;
  if (isCodeMirrorContent(target)) return false;

  const selection = window.getSelection();
  if (!selection) return false;
  const range =
    selection.rangeCount > 0 &&
    target.contains(selection.getRangeAt(0).commonAncestorContainer)
      ? selection.getRangeAt(0)
      : document.createRange();

  if (selection.rangeCount === 0 || !target.contains(range.commonAncestorContainer)) {
    range.selectNodeContents(target);
    range.collapse(false);
  }
  range.deleteContents();
  const textNode = document.createTextNode(text);
  range.insertNode(textNode);
  range.setStartAfter(textNode);
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
  dispatchInput(target, "insertFromPaste", text);
  return true;
}

function clipboardPasteEvent(text: string | null, html: string): ClipboardEvent {
  let clipboardData: DataTransfer;
  try {
    clipboardData = new DataTransfer();
    if (text) clipboardData.setData("text/plain", text);
    if (html) clipboardData.setData("text/html", html);
  } catch {
    // Older WebKit builds do not expose a constructible DataTransfer. Editors
    // only need these read-only fields to handle the same paste transaction.
    clipboardData = {
      types: [text && "text/plain", html && "text/html"].filter(Boolean),
      items: [],
      files: [],
      getData: (type: string) =>
        ["text", "text/plain"].includes(type.toLowerCase())
          ? (text ?? "")
          : type === "text/html"
            ? html
            : "",
    } as unknown as DataTransfer;
  }

  try {
    const event = new ClipboardEvent("paste", {
      bubbles: true,
      cancelable: true,
      clipboardData,
    });
    if (event.clipboardData) return event;
  } catch {
    // ClipboardEvent may also be unavailable/non-constructible in the WebView.
  }
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", { value: clipboardData });
  return event as ClipboardEvent;
}

function dispatchPaste(
  target: HTMLElement,
  text: string | null,
  html = "",
  format: PasteFormat = "auto",
): boolean {
  const event = clipboardPasteEvent(text, html);
  pasteFormats.set(event, format);
  target.dispatchEvent(event);
  return event.defaultPrevented;
}

function nativePaste(target: HTMLElement): boolean {
  let observed = false;
  const onPaste = (event: Event) => {
    if (event.target instanceof Node && target.contains(event.target)) observed = true;
  };
  // Observe before an editor's capture handler stops the event. Some WebViews
  // return false from execCommand even though the editor consumed its paste.
  const owner = target.ownerDocument;
  owner.addEventListener("paste", onPaste, true);
  try {
    return execCommand("paste") || observed;
  } finally {
    owner.removeEventListener("paste", onPaste, true);
  }
}

function sameRange(target: HTMLElement, range?: Range) {
  const current = selectionInside(target)?.getRangeAt(0);
  return (
    current?.startContainer === range?.startContainer &&
    current?.startOffset === range?.startOffset &&
    current?.endContainer === range?.endContainer &&
    current?.endOffset === range?.endOffset
  );
}

async function paste(target: HTMLElement, format: PasteFormat = "auto"): Promise<boolean> {
  if (!target.isConnected || !isWritableEditorTarget(target)) return false;
  const originalText = isTextControl(target) ? target.value : null;
  const originalSelection = isTextControl(target) ? textControlSelection(target) : null;
  const originalRange = isTextControl(target)
    ? null
    : selectionInside(target)?.getRangeAt(0).cloneRange();
  const documentSurface = target.closest("[data-document-id]");
  const documentId = documentSurface?.getAttribute("data-document-id");
  const originalFocus = target.ownerDocument.activeElement;
  const view =
    clipboardView(target) ??
    (isCodeMirrorContent(target) ? CodeMirror.findFromDOM(target) : null);
  const model = view?.state;
  let mutated = false;
  const observer = new MutationObserver(() => {
    mutated = true;
  });
  if (!model)
    observer.observe(target, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
    });
  const { text, html } = await readPayload(
    format !== "plain" &&
      (!!clipboardView(target) || !!target.closest(".markdown-editor__source-host")),
  );
  mutated ||= observer.takeRecords().length > 0;
  observer.disconnect();
  const currentFocus = target.ownerDocument.activeElement;
  if (
    mutated ||
    (view && (view.state.doc !== model?.doc || view.state.selection !== model.selection)) ||
    !target.isConnected ||
    !isWritableEditorTarget(target) ||
    (isTextControl(target)
      ? target.value !== originalText
      : !sameRange(target, originalRange ?? undefined)) ||
    target.closest("[data-document-id]") !== documentSurface ||
    documentSurface?.getAttribute("data-document-id") !== documentId ||
    (currentFocus !== originalFocus &&
      currentFocus instanceof HTMLElement &&
      isTextSurface(currentFocus) &&
      !target.contains(currentFocus))
  ) {
    return false;
  }

  if (isTextControl(target)) {
    const selection = textControlSelection(target);
    if (
      !selection ||
      !originalSelection ||
      selection.start !== originalSelection.start ||
      selection.end !== originalSelection.end
    ) {
      return false;
    }
    // An image-only/empty clipboard must never delete the selected text.
    if (text === "") return false;
    target.focus({ preventScroll: true });
    if (text === null) return nativePaste(target);
    target.setRangeText(text, selection.start, selection.end, "end");
    dispatchInput(target, "insertFromPaste", text);
    return true;
  }

  target.focus({ preventScroll: true });
  if (!target.isConnected || !isWritableEditorTarget(target)) return false;
  if (originalRange && target.contains(originalRange.commonAncestorContainer)) {
    // Focusing a contenteditable after a menu click can collapse its DOM range.
    // Restore the still-valid source selection before its paste handler runs.
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(originalRange);
  }
  if (!text && !html) {
    if (format !== "auto") return false;
    if (nativePaste(target)) return true;
    if (!target.isConnected || !isWritableEditorTarget(target)) return false;
    // Empty payloads let Markdown's native image handler inspect the clipboard.
    // There is deliberately no insertText("") or DOM deletion fallback.
    return dispatchPaste(target, null);
  }
  if (dispatchPaste(target, text, html, format)) return true;
  // PM/CM own parsing, guards and Undo. Never bypass an unhandled/failed paste
  // by mutating their DOM or issuing an insertText command directly.
  if (target.matches(".ProseMirror, .cm-content")) return false;
  if (!target.isConnected || !isWritableEditorTarget(target)) return false;
  return insertContentEditableText(target, text ?? "");
}

function selectAll(target: HTMLElement): boolean {
  target.focus();
  if (isTextControl(target)) {
    target.select();
    return true;
  }

  if (isCodeMirrorContent(target) && execCommand("selectAll")) return true;

  const selection = window.getSelection();
  if (!selection) return execCommand("selectAll");
  const range = document.createRange();
  range.selectNodeContents(target);
  selection.removeAllRanges();
  selection.addRange(range);
  return true;
}

export async function executeEditorContextMenuCommand(
  command: EditorContextMenuCommand,
  sourceTarget?: EventTarget | null,
  linkHref?: string,
): Promise<boolean> {
  const image = resolveImageActionTarget(sourceTarget);
  if (command === "copyImage") {
    return image?.element instanceof HTMLImageElement
      ? copyLoadedImage(image.element)
      : false;
  }
  if (command === "copyImageAddress")
    return image?.reference ? writeClipboard(image.reference) : false;
  if (command === "copyImageMarkdown") {
    if (!image?.reference) return false;
    const markdown = imageMarkdownReference(image);
    return writeClipboardSelection(markdown, markCopiedLinks(image.documentPath, markdown));
  }
  if (command === "editImage")
    return image?.editable ? dispatchVisualEditorCommand(command, image.element) : false;
  if (command === "revealImage") return false; // Native action supplied by the Shell.
  if (command === "previewImage") {
    if (!image) return false;
    const open =
      image.kind === "image"
        ? image.element
        : image.element.querySelector<HTMLElement>("[data-visual-mermaid-id]");
    if (!open || !isActiveEditorSurface(open) || open.closest(".visual-viewer"))
      return false;
    open.click();
    return true;
  }
  if (command === "editMermaidSource") {
    const block =
      image?.kind === "mermaid" ? image.element.closest(".milkdown-code-block") : null;
    const source = block?.querySelector<HTMLElement>(".codemirror-host");
    if (!source) return false;
    if (source.classList.contains("hidden"))
      block?.querySelector<HTMLButtonElement>(".preview-toggle-button")?.click();
    // Vue removes the preview-only class in its queued DOM update.
    await Promise.resolve();
    if (!isActiveEditorSurface(source)) return false;
    const editor = source.querySelector<HTMLElement>(".cm-content");
    editor?.focus();
    return true;
  }
  const link = resolveContextMenuLink(sourceTarget);
  if (command === "copyLink") {
    const href = linkHref ?? link?.href;
    return href ? writeClipboard(href) : false;
  }
  if (command === "openLink" || command === "openLinkNewTab") {
    return link ? activateLink(link, command === "openLinkNewTab") : false;
  }
  if (
    command === "paragraph" ||
    command === "heading1" ||
    command === "heading2" ||
    command === "heading3" ||
    command === "heading4" ||
    command === "heading5" ||
    command === "heading6" ||
    command === "blockquote" ||
    command === "bulletList" ||
    command === "orderedList" ||
    command === "taskList" ||
    command === "toggleBold" ||
    command === "toggleItalic" ||
    command === "toggleStrike" ||
    command === "toggleInlineCode" ||
    command === "clearFormatting" ||
    command === "codeBlock" ||
    command === "horizontalRule" ||
    command === "insertTable" ||
    command === "addRowBefore" ||
    command === "addRowAfter" ||
    command === "deleteRow" ||
    command === "addColumnBefore" ||
    command === "addColumnAfter" ||
    command === "deleteColumn" ||
    command === "deleteTable"
  ) {
    return dispatchVisualEditorCommand(command, sourceTarget);
  }

  const target = resolveEditorTarget(sourceTarget);
  if (!target) return false;
  const visual = clipboardView(target);
  if (command === "insertLocalImage")
    return (
      isWritableEditorTarget(target) &&
      !target.dispatchEvent(
        new Event(INSERT_LOCAL_IMAGE, { bubbles: true, cancelable: true }),
      )
    );
  if (
    visual &&
    (command === "copy" ||
      command === "cut" ||
      command === "copyMarkdown" ||
      command === "copyPlain")
  ) {
    return copyVisual(
      visual,
      command === "copyPlain" ? "plain" : command === "copyMarkdown" ? "markdown" : "auto",
      command === "cut",
    );
  }
  if (isCodeMirrorContent(target) && (command === "copy" || command === "cut")) {
    const view = CodeMirror.findFromDOM(target);
    if (view) {
      const state = view.state;
      if (
        command === "cut" &&
        (!isWritableEditorTarget(target) || state.readOnly || view.composing)
      )
        return false;
      const text = state.selection.ranges
        .map((r) => state.sliceDoc(r.from, r.to))
        .join("\n");
      const source = target.closest<HTMLElement>(".markdown-editor--source")?.dataset
        .documentId;
      if (!text || !(await writeClipboardSelection(text, markCopiedLinks(source, text))))
        return false;
      if (command === "copy") return true;
      if (
        !isActiveEditorSurface(view.dom) ||
        view.state.doc !== state.doc ||
        !state.selection.eq(view.state.selection) ||
        view.state.readOnly ||
        view.composing
      )
        return false;
      view.dispatch({ ...view.state.replaceSelection(""), userEvent: "delete.cut" });
      return true;
    }
  }

  switch (command) {
    case "undo":
      return historyCommand(target, "undo");
    case "redo":
      return historyCommand(target, "redo");
    case "copy":
    case "copyMarkdown":
    case "copyPlain":
      return copy(target);
    case "pastePlain":
    case "pasteMarkdown":
      return paste(target, command === "pastePlain" ? "plain" : "markdown");
    case "cut":
      return cut(target);
    case "paste":
      return paste(target);
    case "selectAll":
      return selectAll(target);
  }
}
