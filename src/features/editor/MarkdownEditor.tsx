import { installImageCollection } from "../image-actions/imageInventory";
import { installAppend } from "../reading-marks/appendExcerpt";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
  isolateHistory,
} from "@codemirror/commands";
import { installSectionMove, planSectionMove } from "../workspace/sectionMove";
import {
  defaultHighlightStyle,
  HighlightStyle,
  syntaxTree,
  syntaxHighlighting,
} from "@codemirror/language";
import { markdown } from "@codemirror/lang-markdown";
import { Compartment, EditorSelection, EditorState, Transaction } from "@codemirror/state";
import { drawSelection, EditorView, highlightActiveLine, keymap } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

import {
  linkDispositionFromPointer,
  markdownLinkTargetAt,
  type LinkDisposition,
} from "./linkTarget";
import { isOversizedInlineImagePaste } from "./pasteGuard";
import { markCopiedLinks, rebaseClipboard } from "./copiedLinks";
import {
  clipboardImagePasteKind,
  installLocalImages,
  type ClipboardImagePasteKind,
  type EditorImageInsertRequest,
} from "./clipboardImage";
import { mergeCompositionChange, sharedTextChange } from "./sharedTextChange";
import { useLinkSuggestions } from "./LinkSuggestions";
import { linkQuery, linkMarkdown, type LinkCatalog } from "./linkCompletion";
import { matchesLinkEdits, type LinkEdit } from "../workspace/linkEdits";
import {
  markdownPositionFromSemantic,
  semanticPositionFromMarkdown,
  type EditorSemanticPosition,
  type EditorViewSnapshot,
  resolveViewRange,
} from "./semanticPosition";
import { sourceHistory, normalizedSource, type HistorySlot } from "./tabHistory";
import type { VisualDocumentCache } from "./visualDocumentCache";
import { VisualMarkdownEditor, type MarkdownEditorLocale } from "./VisualMarkdownEditor";
import type { PreviewVisual } from "../viewer/model";
import { FindBar } from "../find/FindBar";
import { codeFindDecorations, codeMirrorFindTarget } from "../find/codeMirrorFind";
import { usePageFind } from "../find/usePageFind";
import { matchFormattingShortcut } from "../shortcuts/shortcuts";
import { formattingIsBlocked, useFormattingShortcuts } from "./useFormattingShortcuts";
import { runSourceFormatting } from "./sourceFormatting";
import { scheduleInitialRestore, usesBoundedViewport } from "./editorSurface";
import "./MarkdownEditor.css";

export interface SelectionRange {
  readonly from: number;
  readonly to: number;
}

export interface EditorRevealRequest {
  readonly anchor?: string;
  readonly headingText?: string;
  readonly headingIndex?: number;
  readonly imageSource?: string;
  readonly highlightFrom?: number;
  readonly onHighlightResolved?: (found: boolean) => void;
  readonly position?: number;
  readonly semanticPosition?: EditorSemanticPosition;
  /** False reveals a background tab without moving keyboard focus. */
  readonly focus?: boolean;
  readonly requestId: number;
  readonly scrollTop?: number;
}

export type { EditorViewSnapshot } from "./semanticPosition";

export interface MarkdownEditorProps {
  readonly onReadingAction?: (
    editor: HTMLElement,
    action: import("./ReadingSelection").ReadingAction,
  ) => void;
  readonly onHighlightSelection?: (editor: HTMLElement) => boolean | void;
  readonly highlights?: readonly import("../reading-marks/marks").ReadingMark[];
  readonly historySlot?: HistorySlot;
  readonly visualDocumentCache?: VisualDocumentCache;
  readonly documentId: string;
  readonly imageBase?: string;
  readonly instanceId?: string;
  readonly editorKey?: number;
  readonly linkCatalog?: LinkCatalog;
  readonly linkEdits?: readonly LinkEdit[];
  readonly value: string;
  readonly mode: "normal" | "sourceOnly";
  readonly presentationMode?: "visual" | "source";
  readonly readOnly?: boolean;
  readonly autofocus?: boolean;
  /** Controls wrapping inside fenced code blocks on the visual surface. */
  readonly codeWrap?: boolean;
  readonly initialView?: EditorViewSnapshot;
  /** Internal view restoration when a retained surface is attached again. */
  readonly surfaceActivation?: number;
  readonly locale?: MarkdownEditorLocale;
  readonly findRequest?: number;
  readonly onFindRequestConsumed?: (request: number) => void;
  readonly reveal?: EditorRevealRequest;
  readonly showCodeLineNumbers?: boolean;
  readonly showTypingHints?: boolean;
  readonly onChange: (value: string) => void;
  readonly onImagePaste?: (
    selection: SelectionRange,
    kind?: ClipboardImagePasteKind,
  ) => Promise<string>;
  readonly imageInsertRequest?: EditorImageInsertRequest;
  readonly onImageInsertConsumed?: (id: number) => void;
  readonly onInternalLink?: (target: string, disposition: LinkDisposition) => void;
  readonly onPasteRejected?: (message: string) => void;
  readonly onPasteError?: (message: string) => void;
  readonly onOpenVisual?: (visual: PreviewVisual) => void;
  readonly onRevealConsumed?: (requestId: number) => void;
  readonly onViewChange?: (view: EditorViewSnapshot) => void;
}

/**
 * Small integration contract for an explicit visual/source switch. The target
 * surface resolves `semanticPosition` against its own document model instead
 * of treating ProseMirror positions as Markdown offsets.
 */
function viewForSemanticModeSwitch(
  current: EditorViewSnapshot,
  targetScrollTop = 0,
): EditorViewSnapshot {
  return {
    scrollTop: targetScrollTop,
    selectionFrom: 0,
    selectionTo: 0,
    // Resolve while the outgoing surface is still attached. WebKit's two
    // hit tests in posAtCoords would otherwise run on every scroll event.
    semanticPosition: current.semanticPosition ?? current.readViewport?.(),
    semanticEnd: current.semanticEnd,
    selectionText: current.selectionText,
    backward: current.backward,
    viewport: current.viewport,
  };
}

function insertSourceImage(view: EditorView, selection: SelectionRange, markdown: string) {
  view.dispatch({
    changes: { from: selection.from, to: selection.to, insert: markdown },
    selection: { anchor: selection.from + markdown.length },
    annotations: Transaction.userEvent.of("input.paste"),
  });
}

function sourceViewportPosition(view: EditorView): number {
  const bounds = view.scrollDOM.getBoundingClientRect();
  // CM's viewport includes an overscan margin. Its offset midpoint is not the
  // reading position (and can remain unchanged while a short document scrolls).
  if (bounds.width <= 0 || bounds.height <= 0) return view.state.selection.main.from;
  return (
    view.posAtCoords({
      x: bounds.left + bounds.width / 2,
      y: bounds.top + Math.min(bounds.height / 2, 180),
    }) ??
    view.lineBlockAtHeight(
      Math.max(0, bounds.top - view.documentTop + Math.min(180, bounds.height / 2)),
    ).from
  );
}

function sourceRange(doc: string, snapshot?: EditorViewSnapshot) {
  const { anchor, head } = resolveViewRange(
    snapshot,
    (position) => markdownPositionFromSemantic(doc, position),
    (from, to) => doc.slice(from, to),
  );
  const clamp = (pos: number) => Math.max(0, Math.min(doc.length, pos));
  return EditorSelection.range(clamp(anchor), clamp(head));
}

function sourceSnapshot(
  view: EditorView,
  text: string,
  viewport = false,
): EditorViewSnapshot {
  const { from, to, head } = view.state.selection.main;
  const range = !viewport && to > from && to - from <= 4096;
  return {
    scrollTop: view.scrollDOM.scrollTop,
    selectionFrom: from,
    selectionTo: to,
    backward: head < to,
    viewport,
    semanticPosition: semanticPositionFromMarkdown(
      text,
      viewport ? sourceViewportPosition(view) : from,
    ),
    semanticEnd: range ? semanticPositionFromMarkdown(text, to) : undefined,
    selectionText: range ? text.slice(from, to) : undefined,
  };
}

const paperHighlightStyle = HighlightStyle.define([
  { tag: tags.heading1, fontWeight: "760", color: "var(--ink-950)" },
  { tag: tags.heading2, fontWeight: "720", color: "var(--ink-950)" },
  { tag: tags.heading3, fontWeight: "690", color: "var(--ink-900)" },
  { tag: tags.strong, fontWeight: "720", color: "var(--ink-900)" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: [tags.link, tags.url], color: "var(--accent-600)", textDecoration: "underline" },
  {
    tag: tags.monospace,
    fontFamily: '"SFMono-Regular", Menlo, Consolas, monospace',
    color: "var(--ink-700)",
    backgroundColor: "var(--paper-2)",
  },
  { tag: tags.quote, color: "var(--ink-500)" },
]);

const paperEditorTheme = EditorView.theme({
  "&": {
    height: "100%",
    color: "var(--ink-800)",
    backgroundColor: "var(--paper-0)",
    fontSize: "var(--app-editor-font-size, 14px)",
  },
  ".cm-scroller": {
    overflow: "auto",
    fontFamily: '"SFMono-Regular", Menlo, Consolas, monospace',
  },
  ".cm-content": {
    boxSizing: "border-box",
    width: "min(100%, var(--prose-max, 1080px))",
    minHeight: "100%",
    margin: "0 auto",
    padding: "52px clamp(32px, 7vw, 88px) 140px",
    caretColor: "var(--accent-600)",
    lineHeight: "1.72",
  },
  ".cm-line": {
    padding: "1px 0",
  },
  ".cm-focused": {
    outline: "none",
  },
  ".cm-cursor, .cm-dropCursor": {
    borderLeftColor: "var(--accent-600)",
    borderLeftWidth: "2px",
  },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground": {
    backgroundColor: "var(--selection)",
  },
  ".cm-content ::selection": {
    color: "var(--selection-ink)",
    backgroundColor: "var(--selection)",
  },
  ".cm-activeLine": {
    backgroundColor: "var(--code-active-line)",
  },
  ".cm-gutters": {
    display: "none",
  },
});

function requestSourceImages(
  view: EditorView,
  pasteImage: NonNullable<MarkdownEditorProps["onImagePaste"]>,
  pasteKind: ClipboardImagePasteKind,
  isCurrentView: (view: EditorView) => boolean,
  locale: MarkdownEditorLocale,
  onPasteError: MarkdownEditorProps["onPasteError"],
) {
  const selection = view.state.selection.main;
  const originalDocument = view.state.doc;
  void pasteImage({ from: selection.from, to: selection.to }, pasteKind)
    .then((markdown) => {
      if (!isCurrentView(view) || view.composing || !markdown.trim()) return;
      if (view.state.doc !== originalDocument || !view.state.selection.main.eq(selection)) {
        throw new Error(
          locale === "zh-CN"
            ? "图片已保存，但文档在等待期间发生了变化，未插入旧位置。请重新粘贴。"
            : "The image was saved, but the document changed while waiting. Paste again to insert it.",
        );
      }
      insertSourceImage(view, selection, markdown);
    })
    .catch((error: unknown) => {
      if (!isCurrentView(view)) return;
      const message =
        error instanceof Error
          ? error.message
          : locale === "zh-CN"
            ? "图片没有保存"
            : "The image was not saved";
      onPasteError?.(message);
    });
}

const sourcePresentation = [
  drawSelection(),
  highlightActiveLine(),
  EditorView.lineWrapping,
  syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
  syntaxHighlighting(paperHighlightStyle),
  paperEditorTheme,
  codeFindDecorations,
];

let sourceStylesReady = false;

function editorExtensions(
  onChange: (doc: EditorState["doc"]) => void,
  getImagePaste: () => MarkdownEditorProps["onImagePaste"],
  onInternalLink: MarkdownEditorProps["onInternalLink"],
  onPasteRejected: MarkdownEditorProps["onPasteRejected"],
  onPasteError: MarkdownEditorProps["onPasteError"],
  reportView: (view: EditorView, preferViewport?: boolean) => void,
  isCurrentView: (view: EditorView) => boolean,
  locale: MarkdownEditorLocale,
) {
  const openMarkdownLink = (event: MouseEvent, view: EditorView): boolean => {
    if (!onInternalLink || (event.button !== 0 && event.button !== 1)) return false;
    const position = view.posAtCoords({ x: event.clientX, y: event.clientY });
    if (position === null) return false;
    const target = markdownLinkTargetAt(view.state, position);
    if (!target) return false;

    event.preventDefault();
    onInternalLink(
      target,
      linkDispositionFromPointer(
        event.metaKey || event.ctrlKey,
        event.shiftKey,
        event.button,
      ),
    );
    return true;
  };

  const copySelection = (event: ClipboardEvent, view: EditorView) => {
    const { state } = view;
    if (
      !event.clipboardData ||
      state.selection.main.empty ||
      state.selection.ranges.length !== 1 ||
      view.composing ||
      (event.type === "cut" && state.readOnly)
    )
      return false;
    const text = state.sliceDoc(state.selection.main.from, state.selection.main.to);
    const html = markCopiedLinks(
      view.dom.closest<HTMLElement>("[data-document-id]")?.dataset.documentId,
      text,
    );
    if (!html) return false;
    event.preventDefault();
    event.clipboardData.setData("text/plain", text);
    event.clipboardData.setData("text/html", html);
    if (event.type === "cut")
      view.dispatch(state.replaceSelection(""), { userEvent: "delete.cut" });
    return true;
  };
  return [
    markdown(),
    history(),
    sourcePresentation,
    keymap.of([
      ...defaultKeymap.filter((binding) => binding.key !== "Mod-i"),
      ...historyKeymap,
      indentWithTab,
    ]),
    EditorView.updateListener.of((update) => {
      if (update.docChanged) onChange(update.state.doc);
      if (update.selectionSet || update.docChanged) reportView(update.view);
      else if (update.viewportChanged) reportView(update.view, true);
    }),
    EditorView.domEventHandlers({
      copy: copySelection,
      cut: copySelection,
      click(event, view) {
        return event.button === 0 ? openMarkdownLink(event, view) : false;
      },
      auxclick(event, view) {
        return event.button === 1 ? openMarkdownLink(event, view) : false;
      },
      paste(event, view) {
        if (view.state.readOnly) {
          event.preventDefault();
          return true;
        }
        const text = event.clipboardData?.getData("text/plain") ?? "";
        if (
          isOversizedInlineImagePaste(text) ||
          isOversizedInlineImagePaste(event.clipboardData?.getData("text/html") ?? "")
        ) {
          event.preventDefault();
          onPasteRejected?.(
            locale === "zh-CN"
              ? "这段粘贴内容包含很大的内嵌图片数据，已阻止以避免编辑器卡死。"
              : "This paste contains a very large embedded image and was blocked.",
          );
          return true;
        }

        const rebased = rebaseClipboard(
          text,
          event.clipboardData?.getData("text/html") ?? "",
          view.dom.closest<HTMLElement>("[data-document-id]")?.dataset.documentId,
        );
        if (rebased !== undefined) {
          event.preventDefault();
          view.dispatch(view.state.replaceSelection(rebased), { userEvent: "input.paste" });
          return true;
        }
        const pasteImage = getImagePaste();
        const pasteKind = clipboardImagePasteKind(event.clipboardData);
        if (!text && (!pasteImage || !pasteKind)) {
          event.preventDefault();
          return true;
        }
        if (!pasteImage || !pasteKind) return false;

        event.preventDefault();
        requestSourceImages(
          view,
          pasteImage,
          pasteKind,
          isCurrentView,
          locale,
          onPasteError,
        );
        return true;
      },
    }),
  ];
}

// A non-key WKWebView can still deliver marked text to the active input.
// Ignoring its selection change makes CodeMirror reselect the raw text,
// prematurely ending composition and allowing autosave to write the spelling.
class SourceEditorView extends EditorView {
  override get hasFocus() {
    return (
      super.hasFocus ||
      (this.compositionStarted &&
        this.contentDOM.isConnected &&
        this.root.activeElement === this.contentDOM)
    );
  }
}

function SourceMarkdownEditorInstance({
  historySlot,
  documentId,
  linkCatalog,
  linkEdits,
  value,
  mode,
  readOnly = false,
  autofocus = true,
  locale = "zh-CN",
  findRequest,
  onFindRequestConsumed,
  onChange,
  onImagePaste,
  imageInsertRequest,
  onImageInsertConsumed,
  onInternalLink,
  onPasteRejected,
  onPasteError,
  onRevealConsumed,
  onViewChange,
  initialView,
  surfaceActivation,
  reveal,
}: MarkdownEditorProps) {
  const installLinks = useLinkSuggestions(linkCatalog, documentId, locale, readOnly);
  const shortcuts = useFormattingShortcuts();
  const shortcutsRef = useRef(shortcuts);
  useLayoutEffect(() => {
    shortcutsRef.current = shortcuts;
  }, [shortcuts]);
  const hostRef = useRef<HTMLDivElement>(null);
  const readingCompartment = useMemo(() => new Compartment(), []);
  const viewRef = useRef<EditorView | null>(null);
  const sourceTextRef = useRef((doc: EditorState["doc"]) => doc.toString());
  const linkEditsRef = useRef(linkEdits);
  useLayoutEffect(() => {
    linkEditsRef.current = linkEdits;
  }, [linkEdits]);
  const syncValueRef = useRef<(nextValue: string) => void>(() => {});
  const resetCompositionRef = useRef<() => void>(() => {});
  const finishCompositionRef = useRef<() => void>(() => {});
  const findCompositionRef = useRef<() => boolean>(() => false);
  const onChangeRef = useRef(onChange);
  const onImagePasteRef = useRef(onImagePaste);
  const onInternalLinkRef = useRef(onInternalLink);
  const onPasteRejectedRef = useRef(onPasteRejected);
  const onPasteErrorRef = useRef(onPasteError);
  const onRevealConsumedRef = useRef(onRevealConsumed);
  const onViewChangeRef = useRef(onViewChange);
  const latestAutofocusRef = useRef(autofocus);
  const consumedRevealRef = useRef<number | null>(null);
  const consumedImageInsertRef = useRef<number | null>(null);
  const initialViewRestoredRef = useRef(false);
  const cancelInitialRestore = useRef<(() => void) | undefined>(undefined);
  const applyImageInsertRequestRef = useRef<() => void>(() => {});
  const initialConfigRef = useRef({
    surfaceActivation,
    historySlot,
    autofocus,
    initialView,
    reveal,
    locale,
    mode,
    readOnly,
    value,
  });
  const find = usePageFind(findRequest, onFindRequestConsumed);
  const { targetRef: findTargetRef, refresh: refreshFind } = find;

  useLayoutEffect(() => {
    latestAutofocusRef.current = autofocus;
    onChangeRef.current = onChange;
    onImagePasteRef.current = onImagePaste;
    onInternalLinkRef.current = onInternalLink;
    onPasteRejectedRef.current = onPasteRejected;
    onPasteErrorRef.current = onPasteError;
    onRevealConsumedRef.current = onRevealConsumed;
    onViewChangeRef.current = onViewChange;
  }, [
    autofocus,
    onChange,
    onImagePaste,
    onInternalLink,
    onPasteError,
    onPasteRejected,
    onRevealConsumed,
    onViewChange,
  ]);

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    initialViewRestoredRef.current = false;
    const initial = initialConfigRef.current;
    let applyingExternalValue = false;
    let composing = false;
    let compositionFrame = 0;
    let pendingExternalValue: { base: string; value: string } | null = null;
    findCompositionRef.current = () => composing || Boolean(pendingExternalValue);
    const source = sourceHistory(initial.historySlot, initial.value);
    const doc = normalizedSource(initial.value);
    const initialRange = sourceRange(doc, initial.initialView);
    let interacted = false;

    // CodeMirror Text is immutable. Share one materialization between input,
    // selection reports and the controlled value echoed by React.
    let capturedDoc: EditorState["doc"] | undefined;
    let capturedText = doc;
    const textOf = (current: EditorState["doc"]) => {
      if (capturedDoc !== current) {
        capturedDoc = current;
        capturedText = current.toString();
      }
      return capturedText;
    };
    sourceTextRef.current = textOf;
    const reportView = (view: EditorView, preferViewport = false) => {
      if ((!initialViewRestoredRef.current && !interacted) || !host.isConnected) return;
      onViewChangeRef.current?.(
        sourceSnapshot(view, textOf(view.state.doc), preferViewport),
      );
    };

    const state = source.create({
      doc,
      selection: initialRange,
      extensions: [
        readingCompartment.of([
          EditorState.readOnly.of(initial.readOnly),
          EditorView.editable.of(!initial.readOnly),
          EditorView.contentAttributes.of({
            tabindex: "0",
            "aria-readonly": String(initial.readOnly),
          }),
        ]),
        ...editorExtensions(
          (nextDoc) => {
            refreshFind();
            if (host.isConnected && !applyingExternalValue && !pendingExternalValue) {
              onChangeRef.current(source.spelling.restore(textOf(nextDoc)));
            }
          },
          () => onImagePasteRef.current,
          (target, disposition) => onInternalLinkRef.current?.(target, disposition),
          (message) => onPasteRejectedRef.current?.(message),
          (message) => onPasteErrorRef.current?.(message),
          reportView,
          (candidate) =>
            viewRef.current === candidate && host.isConnected && !candidate.state.readOnly,
          initial.locale,
        ),
      ],
    });
    capturedDoc = state.doc;
    const view = new SourceEditorView({
      state,
      parent: host,
      dispatchTransactions(transactions, currentView) {
        // Commands such as Undo may dispatch with filter:false. Enforce the
        // reading boundary before applying any transaction, while allowing the
        // existing passive synchronization path to refresh shared text.
        if (
          !applyingExternalValue &&
          currentView.state.readOnly &&
          transactions.some((transaction) => transaction.docChanged)
        )
          return;
        if (
          cancelInitialRestore.current &&
          transactions.some((tr) => tr.docChanged || tr.selection)
        )
          interacted = true;
        currentView.update(transactions);
      },
    });
    viewRef.current = view;
    const disposeLinks = installLinks(view.contentDOM, () => {
      const { state } = view;
      const sel = state.selection.main;
      if (
        state.readOnly ||
        view.composing ||
        !sel.empty ||
        state.selection.ranges.length !== 1
      )
        return null;
      const at = sel.head;
      const start = Math.max(state.doc.lineAt(at).from, at - 520);
      const query = linkQuery(
        state.sliceDoc(start, at),
        at,
        state.sliceDoc(at, Math.min(state.doc.length, at + 2)),
      );
      if (!query) return null;
      let node = syntaxTree(state).resolveInner(at, -1);
      while (node.parent) {
        if (/^(?:FencedCode|CodeBlock|InlineCode|HTMLBlock|Comment)$/u.test(node.name))
          return null;
        node = node.parent;
      }
      return {
        ...query,
        rect: () => view.coordsAtPos(at),
        insert: (label, href) => {
          const insert = linkMarkdown(label, href);
          view.dispatch({
            changes: { from: query.from, to: query.to, insert },
            selection: { anchor: query.from + insert.length },
            annotations: Transaction.userEvent.of("input.complete"),
          });
        },
      };
    });
    findTargetRef.current = codeMirrorFindTarget(
      view,
      () => composing || Boolean(pendingExternalValue),
      true,
    );
    refreshFind();
    const onFormattingKeyDown = (event: KeyboardEvent) => {
      if (view.state.readOnly || !view.hasFocus || composing || formattingIsBlocked(event))
        return;
      const action = matchFormattingShortcut(event, shortcutsRef.current);
      if (!action) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      runSourceFormatting(view, action);
    };
    host.addEventListener("keydown", onFormattingKeyDown, true);
    const disposeAppend = installAppend(host, (value, markdown) => {
      if (
        view.state.readOnly ||
        view.composing ||
        composing ||
        compositionFrame ||
        pendingExternalValue ||
        !host.isConnected ||
        source.spelling.restore(textOf(view.state.doc)) !== value
      )
        return false;
      const gap =
        !value || value.endsWith("\n\n") ? "" : value.endsWith("\n") ? "\n" : "\n\n";
      view.dispatch({
        changes: { from: view.state.doc.length, insert: gap + markdown },
        selection: view.state.selection,
        annotations: isolateHistory.of("full"),
        scrollIntoView: false,
      });
      return true;
    });
    const disposeImages = installImageCollection(host, (plan, commit) => {
      if (
        view.state.readOnly ||
        view.composing ||
        composing ||
        compositionFrame ||
        pendingExternalValue ||
        !host.isConnected ||
        source.spelling.restore(textOf(view.state.doc)) !== plan.text ||
        textOf(view.state.doc) !== normalizedSource(plan.text)
      )
        return false;
      if (!commit) return true;
      let last = 0,
        offset = 0;
      const changes = plan.edits.map((edit) => {
        const gap = plan.text.slice(last, edit.start);
        offset += gap.length - normalizedSource(gap).length;
        last = edit.end;
        return { from: edit.start - offset, to: edit.end - offset, insert: edit.after };
      });
      source.spelling.rememberOrder(plan.after, normalizedSource(plan.after));
      view.dispatch({
        changes,
        annotations: isolateHistory.of("full"),
        scrollIntoView: false,
      });
      return true;
    });
    const disposeMove = installSectionMove(host, (move) => {
      if (
        view.state.readOnly ||
        view.composing ||
        composing ||
        compositionFrame ||
        pendingExternalValue ||
        !host.isConnected
      )
        return false;
      const value = textOf(view.state.doc);
      if (source.spelling.restore(value) !== move.text) return false;
      const actual =
        value === move.text
          ? move
          : planSectionMove(value, move.index, move.to, move.below);
      if (typeof actual === "string" || normalizedSource(move.after) !== actual.after)
        return false;
      const { anchor, head } = view.state.selection.main;
      if (anchor !== head && actual.crosses(Math.min(anchor, head), Math.max(anchor, head)))
        return false;
      source.spelling.rememberOrder(move.after, actual.after);
      view.dispatch({
        changes: { from: actual.start, to: actual.stop, insert: actual.insert },
        selection: { anchor: actual.position(anchor), head: actual.position(head) },
        annotations: isolateHistory.of("full"),
        scrollIntoView: false,
      });
      return true;
    });
    const disposeLocalImages = installLocalImages(
      host,
      (kind, event) => {
        const paste = onImagePasteRef.current;
        if (!paste || view.composing || view.state.readOnly) return false;
        if (event) {
          const anchor = view.posAtCoords({ x: event.clientX, y: event.clientY });
          if (anchor === null) return false;
          view.dispatch({ selection: { anchor } });
        }
        requestSourceImages(
          view,
          paste,
          kind,
          (current) =>
            viewRef.current === current && host.isConnected && !current.state.readOnly,
          initial.locale,
          (message) => onPasteErrorRef.current?.(message),
        );
        return true;
      },
      () => {
        if (!view.state.readOnly)
          onPasteErrorRef.current?.(
            initial.locale === "zh-CN"
              ? "请插入至多 32 张本地图片。"
              : "Insert up to 32 local images.",
          );
      },
    );
    const preventReadOnlyInput = (event: Event) => {
      if (!view.state.readOnly) return;
      event.preventDefault();
      // The enclosing group still owns internal tab drops.
      if (event.type !== "drop") event.stopImmediatePropagation();
    };
    for (const type of ["beforeinput", "paste", "cut", "drop"]) {
      host.addEventListener(type, preventReadOnlyInput, true);
    }
    const applyExternalValue = (nextValue: string) => {
      const previous = textOf(view.state.doc);
      const change = sharedTextChange(previous, nextValue);
      if (!change) return;
      const edits = linkEditsRef.current;
      const precise = matchesLinkEdits(previous, nextValue, edits)
        ? edits?.map((e) => ({ from: e.start, to: e.end, insert: e.after }))
        : undefined;
      // The first visual edit can append Markdown's terminal newline.
      // Keep that insertion separate so it cannot swallow source history
      // between the actual edit and EOF.
      let changes = precise ?? change;
      if (
        !precise &&
        change.to === previous.length &&
        !previous.endsWith("\n") &&
        nextValue.endsWith("\n")
      ) {
        const body = sharedTextChange(previous, nextValue.slice(0, -1));
        if (body && body.to < previous.length)
          changes = [body, { from: previous.length, to: previous.length, insert: "\n" }];
      }
      const { scrollTop, scrollLeft } = view.scrollDOM;
      applyingExternalValue = true;
      try {
        view.dispatch({
          changes,
          annotations: Transaction.addToHistory.of(false),
        });
      } finally {
        applyingExternalValue = false;
        view.scrollDOM.scrollTop = scrollTop;
        view.scrollDOM.scrollLeft = scrollLeft;
      }
    };
    syncValueRef.current = (nextValue) => {
      const current = textOf(view.state.doc);
      if (pendingExternalValue) {
        pendingExternalValue.value = normalizedSource(nextValue);
        return;
      }
      if (nextValue === source.spelling.restore(current)) return;
      const normalized = normalizedSource(nextValue);
      source.spelling.reset(nextValue, normalized);
      nextValue = normalized;
      if (nextValue === current) return;
      if (!view.state.readOnly && (composing || view.composing)) {
        pendingExternalValue = {
          base: current,
          value: nextValue,
        };
        return;
      }
      applyExternalValue(nextValue);
    };
    const onCompositionStart = () => {
      if (view.state.readOnly) return;
      composing = true;
      window.cancelAnimationFrame(compositionFrame);
    };
    const finishComposition = () => {
      window.cancelAnimationFrame(compositionFrame);
      const pending = pendingExternalValue;
      pendingExternalValue = null;
      composing = false;
      if (!pending || !host.isConnected) return;
      const merged = mergeCompositionChange(
        pending.base,
        textOf(view.state.doc),
        pending.value,
      );
      applyExternalValue(merged);
      if (merged !== pending.value) onChangeRef.current(merged);
    };
    finishCompositionRef.current = finishComposition;
    const onCompositionEnd = () => {
      composing = false;
      // Let the editor finish the compositionend/input transaction first.
      compositionFrame = window.requestAnimationFrame(() => {
        if (!composing) finishComposition();
      });
    };
    resetCompositionRef.current = () => {
      composing = false;
      pendingExternalValue = null;
      window.cancelAnimationFrame(compositionFrame);
    };
    host.addEventListener("compositionstart", onCompositionStart, true);
    host.addEventListener("compositionend", onCompositionEnd);
    const noteInteraction = () => {
      interacted = true;
    };
    const onScroll = () => {
      if (cancelInitialRestore.current) noteInteraction();
      reportView(view, true);
    };
    view.scrollDOM.addEventListener("scroll", onScroll, { passive: true });
    // WKWebView may withhold frames while occluded. Whichever arrives first
    // owns the baseline, and must never overwrite more recent user input.
    const earlyEvents = ["pointerdown", "wheel", "compositionstart", "beforeinput"];
    const stopRestore = () => {
      interacted = false;
      cancelInitialRestore.current = undefined;
      cancelScheduled();
      for (const type of earlyEvents) host.removeEventListener(type, noteInteraction, true);
    };
    const restore = () => {
      if (viewRef.current !== view || initialViewRestoredRef.current) return;
      const changed = interacted || consumedRevealRef.current !== null;
      stopRestore();
      if (!host.isConnected) {
        // A retained surface will receive a fresh snapshot on reattachment.
        initialViewRestoredRef.current = true;
        return;
      }
      const semanticPosition = initial.initialView?.semanticPosition;
      const savedScrollTop = semanticPosition ? 0 : (initial.initialView?.scrollTop ?? 0);
      if (!changed && !semanticPosition) view.scrollDOM.scrollTop = savedScrollTop;
      if (
        !changed &&
        (semanticPosition || savedScrollTop === 0) &&
        initialRange.from > 0 &&
        !initial.reveal
      ) {
        view.dispatch({
          effects: EditorView.scrollIntoView(initialRange.from, {
            y: "start",
            yMargin: initial.initialView?.viewport ? 180 : 40,
          }),
        });
        // Finish the pending CM measure before recording the restoration baseline.
        view.coordsAtPos(initialRange.from);
      }
      initialViewRestoredRef.current = true;
      if (
        !changed &&
        latestAutofocusRef.current &&
        !document.activeElement?.closest("input, textarea, [role=dialog], dialog")
      )
        view.focus();
      reportView(view);
      applyImageInsertRequestRef.current();
    };
    for (const type of earlyEvents)
      host.addEventListener(type, noteInteraction, { capture: true, passive: true });
    const cancelScheduled = scheduleInitialRestore(restore);
    cancelInitialRestore.current = stopRestore;

    return () => {
      stopRestore();
      initialViewRestoredRef.current = false;
      window.cancelAnimationFrame(compositionFrame);
      host.removeEventListener("compositionstart", onCompositionStart, true);
      host.removeEventListener("compositionend", onCompositionEnd);
      view.scrollDOM.removeEventListener("scroll", onScroll);
      syncValueRef.current = () => {};
      sourceTextRef.current = (current) => current.toString();
      resetCompositionRef.current = () => {};
      finishCompositionRef.current = () => {};
      viewRef.current = null;
      findTargetRef.current = null;
      host.removeEventListener("keydown", onFormattingKeyDown, true);
      for (const type of ["beforeinput", "paste", "cut", "drop"]) {
        host.removeEventListener(type, preventReadOnlyInput, true);
      }
      disposeLocalImages();
      disposeAppend();
      disposeImages();
      disposeMove();
      disposeLinks();
      if (!pendingExternalValue) source.remember(view.state);
      view.destroy();
    };
  }, [findTargetRef, readingCompartment, refreshFind, installLinks]);

  useLayoutEffect(() => {
    const view = viewRef.current;
    if (!view || view.state.readOnly === readOnly) return;
    // Preserve text already entered before locking, including a deferred IME
    // merge; reading mode must not silently discard an existing draft.
    if (readOnly && !view.state.readOnly) finishCompositionRef.current();
    const unlock = !readOnly && view.state.readOnly && view.dom.isConnected;
    const { scrollTop, scrollLeft } = view.scrollDOM;
    view.dispatch({
      effects: readingCompartment.reconfigure([
        EditorState.readOnly.of(readOnly),
        EditorView.editable.of(!readOnly),
        EditorView.contentAttributes.of({
          tabindex: "0",
          "aria-readonly": String(readOnly),
        }),
      ]),
    });
    if (unlock) {
      const bounds = view.scrollDOM.getBoundingClientRect();
      const caret = view.coordsAtPos(view.state.selection.main.head);
      if (
        bounds.height > 0 &&
        (!caret || caret.bottom <= bounds.top || caret.top >= bounds.bottom)
      ) {
        view.dispatch({ selection: EditorSelection.cursor(sourceViewportPosition(view)) });
      }
      if (
        latestAutofocusRef.current &&
        !view.dom.ownerDocument.activeElement?.closest(
          "input, textarea, [role=dialog], dialog",
        )
      )
        view.focus();
      view.scrollDOM.scrollTop = scrollTop;
      view.scrollDOM.scrollLeft = scrollLeft;
    }
    findTargetRef.current = codeMirrorFindTarget(
      view,
      () => findCompositionRef.current(),
      true,
    );
    refreshFind();
  }, [findTargetRef, readOnly, readingCompartment, refreshFind]);

  useLayoutEffect(() => {
    resetCompositionRef.current();
    syncValueRef.current(value);
    // A newly reattached surface must discard an old IME merge and consume the
    // current authority even if the prop text equals its pre-detachment value.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [surfaceActivation]);

  useLayoutEffect(() => {
    syncValueRef.current(value);
  }, [value]);

  useEffect(() => {
    if (surfaceActivation === undefined) return;
    const view = viewRef.current;
    if (!view || surfaceActivation === initialConfigRef.current.surfaceActivation) return;
    // A rapid round trip can reattach this view before its first frame.
    // Only the new activation's selection and viewport are authoritative.
    cancelInitialRestore.current?.();
    const semantic = initialView?.semanticPosition;
    const doc = sourceTextRef.current(view.state.doc);
    const range = initialView ? sourceRange(doc, initialView) : view.state.selection.main;
    initialViewRestoredRef.current = false;
    view.dispatch({ selection: range });
    if (semantic && initialView) {
      if (!initialView.viewport) view.scrollDOM.scrollTop = initialView.scrollTop;
      const caret = initialView.viewport ? null : view.coordsAtPos(range.from);
      const bounds = view.scrollDOM.getBoundingClientRect();
      if (!caret || caret.top < bounds.top || caret.bottom > bounds.bottom) {
        view.dispatch({
          effects: EditorView.scrollIntoView(range.from, {
            y: "start",
            yMargin: initialView.viewport ? 180 : 40,
          }),
        });
        view.coordsAtPos(range.from);
      }
    } else if (initialView) view.scrollDOM.scrollTop = initialView.scrollTop;
    view.requestMeasure();
    if (autofocus) view.focus();
    initialViewRestoredRef.current = true;
    onViewChangeRef.current?.(sourceSnapshot(view, doc));
    // Snapshot and focus are captured for this activation, not every scroll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [surfaceActivation]);

  useEffect(() => {
    applyImageInsertRequestRef.current = () => {
      const request = imageInsertRequest;
      const view = viewRef.current;
      if (
        !request ||
        !view ||
        !view.dom.isConnected ||
        !initialViewRestoredRef.current ||
        consumedImageInsertRef.current === request.id
      )
        return;
      consumedImageInsertRef.current = request.id;
      try {
        if (
          view.state.readOnly ||
          request.documentId !== documentId ||
          request.editorMode !== "source" ||
          request.expectedText !== sourceTextRef.current(view.state.doc) ||
          !request.markdown.trim()
        ) {
          return;
        }
        insertSourceImage(view, request.selection, request.markdown);
      } catch (error: unknown) {
        if (error instanceof Error) onPasteErrorRef.current?.(error.message);
      } finally {
        onImageInsertConsumed?.(request.id);
      }
    };
    applyImageInsertRequestRef.current();
    return () => {
      applyImageInsertRequestRef.current = () => {};
    };
  }, [documentId, imageInsertRequest, onImageInsertConsumed]);

  useEffect(() => {
    const view = viewRef.current;
    if (
      !view ||
      reveal?.position === undefined ||
      consumedRevealRef.current === reveal.requestId
    ) {
      return;
    }
    const position = Math.max(0, Math.min(reveal.position, view.state.doc.length));
    view.dispatch({
      selection: EditorSelection.cursor(position),
      effects:
        reveal.scrollTop === undefined
          ? EditorView.scrollIntoView(position, { y: "start", yMargin: 40 })
          : undefined,
    });
    if (reveal.scrollTop !== undefined) view.scrollDOM.scrollTop = reveal.scrollTop;
    if (reveal.focus === undefined || (reveal.focus && autofocus)) view.focus();
    consumedRevealRef.current = reveal.requestId;
    onRevealConsumedRef.current?.(reveal.requestId);
  }, [autofocus, reveal]);

  return (
    <div
      aria-label="Markdown 编辑器"
      className={`markdown-editor markdown-editor--source markdown-editor--${mode}`}
      data-document-id={documentId}
      data-read-only={String(readOnly)}
    >
      <FindBar find={find} locale={locale} readOnly={readOnly} />
      <div className="markdown-editor__source-host" ref={hostRef} />
    </div>
  );
}

interface SurfaceCoordinatorState {
  readonly activeMode: "visual" | "source";
  readonly activation: number;
  readonly activationView?: EditorViewSnapshot;
  readonly inactiveScrollTop?: number;
  readonly snapshots: Partial<
    Record<
      "visual" | "source",
      {
        readonly value: string;
        readonly view: EditorViewSnapshot;
        readonly activation: number;
      }
    >
  >;
}

function CoordinatedMarkdownEditor(props: MarkdownEditorProps) {
  const presentationMode =
    props.mode === "sourceOnly" ? "source" : (props.presentationMode ?? "visual");
  const [keepLayout] = useState(
    () => props.mode === "normal" && usesBoundedViewport(props.value.length),
  );
  useLayoutEffect(() => {
    if (!keepLayout || sourceStylesReady) return;
    // Mount CodeMirror's global styles before the long visual DOM exists.
    // Otherwise the first switch restyles every paragraph in WebKit.
    if (presentationMode === "visual")
      new EditorView({ root: document, extensions: sourcePresentation }).destroy();
    sourceStylesReady = true;
  }, [keepLayout, presentationMode]);
  const notifyViewChange = props.onViewChange;
  const notifyChange = props.onChange;
  // Both editors report a new selection in the same turn as the edit, before
  // React has committed the new value. Bind each snapshot to that exact text.
  const latestText = useRef(props.value);
  useLayoutEffect(() => {
    latestText.current = props.value;
  }, [props.value]);
  const onChange = useCallback(
    (value: string) => {
      latestText.current = value;
      notifyChange(value);
    },
    [notifyChange],
  );
  const [coordinator, setCoordinator] = useState<SurfaceCoordinatorState>(() => ({
    activeMode: presentationMode,
    activation: 0,
    snapshots: {},
  }));
  const switchedSurface = coordinator.activeMode !== presentationMode;
  const previousSnapshot = coordinator.snapshots[coordinator.activeMode]?.view;
  const savedTarget = coordinator.snapshots[presentationMode];
  let initialView = coordinator.activationView ?? props.initialView;
  if (!props.reveal) {
    if (savedTarget?.value === props.value) {
      const { scrollTop, selectionFrom, selectionTo, backward } = savedTarget.view;
      initialView = { scrollTop, selectionFrom, selectionTo, backward };
    } else if (
      switchedSurface &&
      (previousSnapshot?.semanticPosition || previousSnapshot?.readViewport)
    ) {
      initialView = viewForSemanticModeSwitch(
        previousSnapshot,
        coordinator.inactiveScrollTop,
      );
    }
  }
  if (switchedSurface) {
    setCoordinator({
      ...coordinator,
      activeMode: presentationMode,
      activation: coordinator.activation + 1,
      activationView: initialView,
      inactiveScrollTop: previousSnapshot?.scrollTop,
    });
  }

  const onViewChange = useCallback(
    (view: EditorViewSnapshot) => {
      const value = latestText.current;
      setCoordinator((current) => {
        if (
          current.activeMode !== presentationMode ||
          current.activation !== coordinator.activation
        )
          return current;
        const prior = current.snapshots[presentationMode];
        // The first report after attaching is a baseline, not user navigation.
        // A subsequent change invalidates only the opposite surface's stale position.
        const moved =
          prior?.activation === current.activation &&
          (prior.view.selectionFrom !== view.selectionFrom ||
            prior.view.selectionTo !== view.selectionTo ||
            prior.view.backward !== view.backward ||
            Math.abs(prior.view.scrollTop - view.scrollTop) > 1);
        const snapshots = { ...current.snapshots };
        if (moved) delete snapshots[presentationMode === "visual" ? "source" : "visual"];
        snapshots[presentationMode] = {
          value,
          view,
          activation: current.activation,
        };
        return { ...current, snapshots };
      });
      notifyViewChange?.(view);
    },
    [notifyViewChange, presentationMode, coordinator.activation],
  );

  const surfaceProps = {
    ...props,
    initialView,
    onChange,
    onViewChange,
    surfaceActivation: coordinator.activation,
  };

  const surfaces = (
    <>
      <RetainedSurface
        active={presentationMode === "source"}
        surface="source"
        editorProps={surfaceProps}
      />
      <RetainedSurface
        active={presentationMode === "visual"}
        keepLayout={keepLayout}
        surface="visual"
        editorProps={surfaceProps}
      />
    </>
  );
  return keepLayout ? <div className="markdown-editor__stack">{surfaces}</div> : surfaces;
}

const FrozenEditorSurface = memo(
  function FrozenEditorSurface({
    surface,
    editorProps,
  }: {
    active: boolean;
    surface: "visual" | "source";
    editorProps: MarkdownEditorProps;
  }) {
    return surface === "visual" ? (
      <VisualMarkdownEditor {...editorProps} />
    ) : (
      <SourceMarkdownEditorInstance {...editorProps} />
    );
  },
  (previous, next) =>
    !next.active ||
    (previous.active === next.active && previous.editorProps === next.editorProps),
);

function RetainedSurface({
  active,
  keepLayout = false,
  surface,
  editorProps,
}: {
  active: boolean;
  keepLayout?: boolean;
  surface: "visual" | "source";
  editorProps: MarkdownEditorProps;
}) {
  const [host] = useState(() => {
    const element = document.createElement("div");
    element.className = "markdown-editor__retained-host";
    return element;
  });
  const [visited, setVisited] = useState(active);
  const mountRef = useRef<HTMLDivElement>(null);
  if (active && !visited) setVisited(true);
  const parked = keepLayout && visited && !active;
  const mounted = active || parked;
  useLayoutEffect(() => {
    if (!mounted) return;
    const mount = mountRef.current;
    if (!mount) return;
    mount.append(host);
    return () => host.remove();
  }, [mounted, host]);
  useLayoutEffect(() => {
    if (!parked) return;
    // 'inert' invalidates inherited styles across the entire note in WebKit.
    // Clip for hit testing, remove tab stops and reject late focus requests.
    const rejectFocus = (event: FocusEvent) => {
      if (event.target instanceof HTMLElement) event.target.blur();
      if (event.relatedTarget instanceof HTMLElement && !host.contains(event.relatedTarget))
        event.relatedTarget.focus({ preventScroll: true });
      event.stopPropagation();
    };
    host.addEventListener("focus", rejectFocus, true);
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && host.contains(focused)) focused.blur();
    // Never mutate descendants owned by ProseMirror. Attribute changes there
    // would be reported as document edits by its mutation observer.
    const stops = new Map<HTMLElement, string | null>();
    for (const el of host.querySelectorAll<HTMLElement>(
      ".ProseMirror, :is(button,input,textarea,select,summary,[tabindex]):not(.ProseMirror *)",
    )) {
      if (el.tabIndex < 0 && !el.isContentEditable) continue;
      stops.set(el, el.getAttribute("tabindex"));
      el.tabIndex = -1;
    }
    return () => {
      host.removeEventListener("focus", rejectFocus, true);
      for (const [el, value] of stops) {
        if (value === null) el.removeAttribute("tabindex");
        else el.setAttribute("tabindex", value);
      }
    };
  }, [parked, host]);
  return (
    <div
      className="markdown-editor__surface-slot"
      hidden={!mounted}
      aria-hidden={parked || undefined}
      data-parked-visual={parked ? "" : undefined}
      ref={mountRef}
    >
      {visited &&
        createPortal(
          <FrozenEditorSurface
            active={active}
            surface={surface}
            editorProps={editorProps}
          />,
          host,
        )}
    </div>
  );
}

export function MarkdownEditor(props: MarkdownEditorProps) {
  const scope = `${props.instanceId ?? ""}:${props.editorKey ?? props.documentId}`;
  return <CoordinatedMarkdownEditor {...props} key={scope} />;
}
