import { copyPlainText, showCopyResult } from "../editor/copyFeedback";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { syntaxHighlighting, type LanguageDescription } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import {
  Compartment,
  EditorSelection,
  EditorState,
  Text,
  Transaction,
  type Extension,
} from "@codemirror/state";
import {
  Decoration,
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import { sourceHistory, normalizedSource, type HistorySlot } from "../editor/tabHistory";
import { codeHighlightStyle } from "../editor/codeHighlightStyle";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { mergeCompositionChange, sharedTextChange } from "../editor/sharedTextChange";
import { FindBar } from "../find/FindBar";
import { codeFindDecorations, codeMirrorFindTarget } from "../find/codeMirrorFind";
import { usePageFind } from "../find/usePageFind";
import "./CodeFilePreview.css";

export type CodeFilePreviewVariant = "tab" | "popover" | "split";

export interface CodeFileViewSnapshot {
  readonly scrollTop: number;
  readonly selectionFrom: number;
  readonly selectionTo: number;
}

export interface CodeFilePreviewProps {
  readonly path: string;
  readonly instanceId?: string;
  readonly editorKey?: number;
  readonly historySlot?: HistorySlot;
  readonly content: string;
  readonly language: string;
  readonly startLine?: number;
  readonly targetLine?: number;
  /** @deprecated Prefer variant="popover". Kept while older shell call sites migrate. */
  readonly compact?: boolean;
  readonly variant?: CodeFilePreviewVariant;
  readonly codeWrap?: boolean;
  readonly showLineNumbers?: boolean;
  readonly locale?: "zh-CN" | "en-US";
  readonly findRequest?: number;
  readonly onFindRequestConsumed?: (request: number) => void;
  /** Code previews are read-only unless a caller explicitly enables editing. */
  readonly editable?: boolean;
  /** Reading mode also locks an otherwise editable code tab. */
  readonly readOnly?: boolean;
  readonly initialView?: CodeFileViewSnapshot;
  readonly onChange?: (content: string) => void;
  readonly onViewChange?: (view: CodeFileViewSnapshot) => void;
  readonly onOpenFile?: () => void;
  readonly onOpenSide?: () => void;
  readonly onClose?: () => void;
}

interface PreviewCompartments {
  readonly editable: Compartment;
  readonly highlight: Compartment;
  readonly language: Compartment;
  readonly lineNumbers: Compartment;
  readonly wrap: Compartment;
}

interface LivePreviewProps {
  editable: boolean;
  onChange?: (content: string) => void;
  onViewChange?: (view: CodeFileViewSnapshot) => void;
}

interface InitialPreviewConfig {
  readonly historySlot?: HistorySlot;
  readonly codeWrap: boolean;
  readonly content: string;
  readonly editable: boolean;
  readonly showLineNumbers: boolean;
  readonly startLine: number;
  readonly targetLine?: number;
  readonly initialView?: CodeFileViewSnapshot;
}

const previewTheme = EditorView.theme({
  "&": {
    height: "100%",
    minWidth: "0",
    backgroundColor: "var(--paper-1)",
    color: "var(--ink-900)",
  },
  ".cm-scroller": {
    overflow: "auto",
    fontFamily: '"SFMono-Regular", Menlo, Consolas, monospace',
    fontSize: "13px",
    lineHeight: "1.65",
  },
  ".cm-content": {
    boxSizing: "border-box",
    minHeight: "100%",
    padding: "14px 0 32px",
    fontFamily: "inherit",
    fontVariantLigatures: "none",
    textAlign: "left",
  },
  ".cm-line": {
    boxSizing: "border-box",
    minHeight: "1.65em",
    padding: "0 16px",
    fontFamily: "inherit",
  },
  ".cm-gutters": {
    borderRight: "1px solid var(--line-200)",
    backgroundColor: "var(--paper-2)",
    color: "var(--ink-500)",
  },
  ".cm-gutterElement": {
    boxSizing: "border-box",
    paddingLeft: "8px",
    paddingRight: "10px",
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
  ".cm-activeLineGutter": {
    color: "var(--ink-700)",
    backgroundColor: "var(--code-active-gutter)",
  },
  ".cm-focused": { outline: "none" },
});

const LANGUAGE_LABELS: Readonly<Record<string, string>> = {
  csharp: "C#",
  cpp: "C++",
  css: "CSS",
  graphql: "GraphQL",
  html: "HTML",
  javascript: "JavaScript",
  json: "JSON",
  jsx: "JSX",
  php: "PHP",
  protobuf: "Protocol Buffers",
  sql: "SQL",
  tsx: "TSX",
  typescript: "TypeScript",
  xml: "XML",
  yaml: "YAML",
};

function languageLabel(language: string, locale: "zh-CN" | "en-US"): string {
  const normalized = language.trim().toLowerCase();
  if (!normalized || normalized === "text" || normalized === "plaintext") {
    return locale === "zh-CN" ? "纯文本" : "Plain Text";
  }
  if (normalized === "config") return locale === "zh-CN" ? "配置" : "Config";
  return (
    LANGUAGE_LABELS[normalized] ?? normalized.charAt(0).toUpperCase() + normalized.slice(1)
  );
}

function resolveLanguageDescription(language: string): LanguageDescription | undefined {
  const normalized = language.trim().toLowerCase();
  if (!normalized || normalized === "text" || normalized === "plaintext") return undefined;
  return languages.find(
    (candidate) =>
      candidate.name.toLowerCase() === normalized ||
      candidate.alias.some((alias) => alias.toLowerCase() === normalized),
  );
}

function targetLineDecorations(
  content: Text,
  startLine: number,
  targetLine?: number,
): { decoration: Extension; position?: number } {
  const localLine = targetLine ? targetLine - startLine + 1 : 0;
  const position =
    Number.isInteger(localLine) && localLine > 0 && localLine <= content.lines
      ? content.line(localLine).from
      : undefined;
  return {
    decoration:
      position === undefined
        ? EditorView.decorations.of(Decoration.none)
        : EditorView.decorations.of(
            Decoration.set([
              Decoration.line({ class: "code-file-preview__target-line" }).range(position),
            ]),
          ),
    position,
  };
}

function editableExtensions(editable: boolean): Extension {
  return [
    EditorState.readOnly.of(!editable),
    EditorView.editable.of(editable),
    EditorView.contentAttributes.of({ tabindex: "0", "aria-readonly": String(!editable) }),
  ];
}

function lineNumberExtensions(showLineNumbers: boolean, startLine: number): Extension {
  return showLineNumbers
    ? [
        lineNumbers({ formatNumber: (line) => String(line + startLine - 1) }),
        highlightActiveLineGutter(),
      ]
    : [];
}

export function CodeFilePreview({
  path,
  instanceId,
  editorKey,
  historySlot,
  content,
  language,
  startLine = 1,
  targetLine,
  compact = false,
  variant: requestedVariant,
  codeWrap = true,
  showLineNumbers = true,
  locale = "zh-CN",
  findRequest,
  onFindRequestConsumed,
  editable: requestedEditable = false,
  readOnly = false,
  initialView,
  onChange,
  onViewChange,
  onOpenFile,
  onOpenSide,
  onClose,
}: CodeFilePreviewProps) {
  const viewIdentity = editorKey ?? path;
  const editable = requestedEditable && !readOnly;
  const variant = requestedVariant ?? (compact ? "popover" : "tab");
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const syncContentRef = useRef<(nextContent: string) => void>(() => {});
  const findCompositionRef = useRef<() => boolean>(() => false);
  const finishCompositionRef = useRef<() => void>(() => {});
  const livePropsRef = useRef<LivePreviewProps>({ editable, onChange, onViewChange });
  const currentConfigRef = useRef<InitialPreviewConfig>({
    historySlot,
    codeWrap,
    content,
    editable,
    showLineNumbers,
    startLine,
    targetLine,
    initialView,
  });
  const comparePosition = useRef<{ position: number; view: EditorView } | null>(null);
  const [pinnedLine, setPinnedLine] = useState<number>();

  const find = usePageFind(findRequest, onFindRequestConsumed);
  const { targetRef: findTargetRef, refresh: refreshFind } = find;
  const compartments = useMemo<PreviewCompartments>(
    () => ({
      editable: new Compartment(),
      highlight: new Compartment(),
      language: new Compartment(),
      lineNumbers: new Compartment(),
      wrap: new Compartment(),
    }),
    [],
  );

  useLayoutEffect(() => {
    livePropsRef.current = { editable, onChange, onViewChange };
  }, [editable, onChange, onViewChange]);

  useLayoutEffect(() => {
    currentConfigRef.current = {
      historySlot,
      codeWrap,
      content,
      editable,
      showLineNumbers,
      startLine,
      targetLine,
      initialView,
    };
  }, [
    codeWrap,
    content,
    editable,
    historySlot,
    initialView,
    showLineNumbers,
    startLine,
    targetLine,
  ]);

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const initial = currentConfigRef.current;
    let applyingExternalContent = false;
    let composing = false;
    let compositionFrame = 0;
    let pendingExternalContent: { base: string; value: string } | null = null;
    findCompositionRef.current = () => composing || Boolean(pendingExternalContent);
    const reportView = (view: EditorView) => {
      const selection = view.state.selection.main;
      livePropsRef.current.onViewChange?.({
        scrollTop: view.scrollDOM.scrollTop,
        selectionFrom: selection.from,
        selectionTo: selection.to,
      });
    };
    // Use CodeMirror's line coordinates even when the input has CRLFs.
    const doc = Text.of(initial.content.split(/\r\n?|\n/u));
    const initialHighlight = targetLineDecorations(
      doc,
      initial.startLine,
      initial.targetLine,
    );
    const source = sourceHistory(initial.historySlot, initial.content);
    const state = source.create({
      doc,
      selection: EditorSelection.range(
        initialHighlight.position ??
          Math.max(0, Math.min(initial.initialView?.selectionFrom ?? 0, doc.length)),
        initialHighlight.position ??
          Math.max(
            0,
            Math.min(
              initial.initialView?.selectionTo ?? initial.initialView?.selectionFrom ?? 0,
              doc.length,
            ),
          ),
      ),
      extensions: [
        compartments.editable.of(editableExtensions(initial.editable)),
        // History must stay installed when reading is toggled so returning to
        // editing retains the same Undo/Redo stack.
        history(),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        compartments.lineNumbers.of(
          lineNumberExtensions(initial.showLineNumbers, initial.startLine),
        ),
        compartments.wrap.of(initial.codeWrap ? EditorView.lineWrapping : []),
        compartments.highlight.of(initialHighlight.decoration),
        compartments.language.of([]),
        highlightActiveLine(),
        drawSelection(),
        syntaxHighlighting(codeHighlightStyle, { fallback: true }),
        previewTheme,
        codeFindDecorations,
        EditorView.updateListener.of((update) => {
          if (update.docChanged && comparePosition.current?.view === update.view) {
            const pin = comparePosition.current;
            pin.position = update.changes.mapPos(pin.position, 1);
            setPinnedLine(update.state.doc.lineAt(pin.position).number);
          }
          if (update.docChanged) refreshFind();
          if (update.docChanged && !applyingExternalContent && !pendingExternalContent) {
            const live = livePropsRef.current;
            if (live.editable)
              live.onChange?.(source.spelling.restore(update.state.doc.toString()));
          }
          if (update.selectionSet || update.docChanged) reportView(update.view);
        }),
      ],
    });
    const view = new EditorView({
      state,
      parent: host,
      dispatchTransactions(transactions, currentView) {
        if (
          !applyingExternalContent &&
          !livePropsRef.current.editable &&
          transactions.some((transaction) => transaction.docChanged)
        )
          return;
        currentView.update(transactions);
      },
    });
    viewRef.current = view;
    comparePosition.current = null;
    setPinnedLine(undefined);
    findTargetRef.current = codeMirrorFindTarget(view, () => findCompositionRef.current());
    refreshFind();
    const applyExternalContent = (nextContent: string) => {
      const change = sharedTextChange(view.state.doc.toString(), nextContent);
      if (!change) return;
      const { scrollTop, scrollLeft } = view.scrollDOM;
      applyingExternalContent = true;
      try {
        const config = currentConfigRef.current;
        view.dispatch({
          changes: change,
          annotations: Transaction.addToHistory.of(false),
          effects: config.targetLine
            ? compartments.highlight.reconfigure(
                targetLineDecorations(
                  view.state.toText(nextContent),
                  config.startLine,
                  config.targetLine,
                ).decoration,
              )
            : undefined,
        });
      } finally {
        applyingExternalContent = false;
        view.scrollDOM.scrollTop = scrollTop;
        view.scrollDOM.scrollLeft = scrollLeft;
      }
    };
    syncContentRef.current = (input) => {
      // CodeMirror normalizes line endings on construction. Diff in that same
      // coordinate space so CRs cannot reappear as edits and shift the caret.
      const nextContent = normalizedSource(input);
      const current = view.state.doc.toString();
      if (pendingExternalContent) {
        pendingExternalContent.value = nextContent;
        return;
      }
      if (input !== source.spelling.restore(current))
        source.spelling.reset(input, nextContent);
      if (nextContent === current) return;
      if (livePropsRef.current.editable && (composing || view.composing)) {
        pendingExternalContent = {
          base: current,
          value: nextContent,
        };
        return;
      }
      applyExternalContent(nextContent);
    };
    const onCompositionStart = () => {
      if (!livePropsRef.current.editable) return;
      composing = true;
      window.cancelAnimationFrame(compositionFrame);
    };
    const finishComposition = () => {
      window.cancelAnimationFrame(compositionFrame);
      const pending = pendingExternalContent;
      pendingExternalContent = null;
      composing = false;
      if (!pending) return;
      const merged = mergeCompositionChange(
        pending.base,
        view.state.doc.toString(),
        pending.value,
      );
      applyExternalContent(merged);
      if (merged !== pending.value) livePropsRef.current.onChange?.(merged);
    };
    finishCompositionRef.current = finishComposition;
    const onCompositionEnd = () => {
      composing = false;
      compositionFrame = window.requestAnimationFrame(() => {
        if (!composing) finishComposition();
      });
    };
    const onScroll = () => reportView(view);
    const preventReadOnlyInput = (event: Event) => {
      if (livePropsRef.current.editable) return;
      event.preventDefault();
      // The enclosing group still owns internal tab drops.
      if (event.type !== "drop") event.stopImmediatePropagation();
    };
    for (const type of ["beforeinput", "paste", "cut", "drop"]) {
      host.addEventListener(type, preventReadOnlyInput, true);
    }
    host.addEventListener("compositionstart", onCompositionStart, true);
    host.addEventListener("compositionend", onCompositionEnd);
    view.scrollDOM.addEventListener("scroll", onScroll, { passive: true });
    const restoreFrame = window.requestAnimationFrame(() => {
      // A newer navigation or edit supersedes the initial restoration.
      const latest = currentConfigRef.current;
      if (
        latest.targetLine !== initial.targetLine ||
        latest.startLine !== initial.startLine ||
        view.state.doc !== state.doc ||
        !view.state.selection.eq(state.selection)
      )
        return;
      if (initialHighlight.position !== undefined) {
        view.dispatch({
          effects: EditorView.scrollIntoView(initialHighlight.position, { y: "center" }),
        });
      } else {
        view.scrollDOM.scrollTop = initial.initialView?.scrollTop ?? 0;
      }
      reportView(view);
    });
    return () => {
      window.cancelAnimationFrame(restoreFrame);
      window.cancelAnimationFrame(compositionFrame);
      host.removeEventListener("compositionstart", onCompositionStart, true);
      host.removeEventListener("compositionend", onCompositionEnd);
      view.scrollDOM.removeEventListener("scroll", onScroll);
      for (const type of ["beforeinput", "paste", "cut", "drop"]) {
        host.removeEventListener(type, preventReadOnlyInput, true);
      }
      syncContentRef.current = () => {};
      finishCompositionRef.current = () => {};
      if (viewRef.current === view) viewRef.current = null;
      findTargetRef.current = null;
      if (!pendingExternalContent) source.remember(view.state);
      view.destroy();
    };
    // The mounted view is updated through compartments below instead of being rebuilt.
  }, [compartments, findTargetRef, instanceId, viewIdentity, refreshFind]);

  useLayoutEffect(() => {
    syncContentRef.current(content);
  }, [content]);

  useLayoutEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    if (!editable && !view.state.readOnly) finishCompositionRef.current();
    view.dispatch({
      effects: compartments.editable.reconfigure(editableExtensions(editable)),
    });
    findTargetRef.current = codeMirrorFindTarget(view, () => findCompositionRef.current());
    refreshFind();
  }, [compartments, editable, findTargetRef, refreshFind]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: compartments.lineNumbers.reconfigure(
        lineNumberExtensions(showLineNumbers, startLine),
      ),
    });
  }, [compartments, showLineNumbers, startLine]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: compartments.wrap.reconfigure(codeWrap ? EditorView.lineWrapping : []),
    });
  }, [codeWrap, compartments]);

  // Publish the destination and its decoration in the same commit as the
  // line number. Passive content changes must not reposition the selection.
  const lastTarget = useRef<{
    view: EditorView;
    startLine: number;
    targetLine?: number;
  } | null>(null);
  useLayoutEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const previous = lastTarget.current;
    lastTarget.current = { view, startLine, targetLine };
    if (previous?.view !== view) return; // Already initialized by the constructor.
    const { decoration, position } = targetLineDecorations(
      view.state.doc,
      startLine,
      targetLine,
    );
    const navigate = previous.startLine !== startLine || previous.targetLine !== targetLine;
    const highlight = compartments.highlight.reconfigure(decoration);
    if (navigate && position !== undefined) {
      view.dispatch({
        selection: EditorSelection.cursor(position),
        effects: [highlight, EditorView.scrollIntoView(position, { y: "center" })],
      });
    } else {
      view.dispatch({ effects: highlight });
    }
  }, [compartments, content, instanceId, viewIdentity, startLine, targetLine]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    let disposed = false;
    const description = resolveLanguageDescription(language);
    // Remove a previous parser immediately so a slow lazy import can never make a
    // newly opened JSON/shell/etc. file look like the language from the prior tab.
    view.dispatch({ effects: compartments.language.reconfigure([]) });
    if (!description) {
      return;
    }
    void description
      .load()
      .then((support) => {
        if (!disposed && viewRef.current === view) {
          view.dispatch({ effects: compartments.language.reconfigure(support) });
        }
      })
      .catch(() => {
        // Missing optional language packages degrade to a clean plain-text
        // CodeMirror surface. Never fall back to Markdown/rich-text rendering.
        if (!disposed && viewRef.current === view) {
          view.dispatch({ effects: compartments.language.reconfigure([]) });
        }
      });
    return () => {
      disposed = true;
    };
  }, [compartments, instanceId, language, viewIdentity]);

  const isChinese = locale === "zh-CN";
  const className = `code-file-preview code-file-preview--${variant}`;
  return (
    <section
      className={className}
      data-editable={editable ? "true" : "false"}
      data-read-only={String(!editable)}
      data-language={language.trim().toLowerCase() || "text"}
      data-testid="code-file-preview"
      data-variant={variant}
    >
      <header className="code-file-preview__toolbar">
        <div className="code-file-preview__identity">
          <span className="code-file-preview__language">
            {languageLabel(language, locale)}
          </span>
          <span className="code-file-preview__path" title={path}>
            {path}
          </span>
          {targetLine && (
            <span className="code-file-preview__line">
              {isChinese ? `第 ${targetLine} 行` : `Line ${targetLine}`}
            </span>
          )}
        </div>
        <div className="code-file-preview__actions">
          {variant === "tab" && (
            <div className="code-file-preview__pins">
              <button
                type="button"
                title={
                  isChinese
                    ? "标记当前行，再次点击与光标位置互换"
                    : "Pin the current line, then swap positions"
                }
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  const view = viewRef.current;
                  if (!view || view.composing || findCompositionRef.current()) return;
                  const prior = comparePosition.current;
                  const position = view.state.selection.main.head;
                  comparePosition.current = { position, view };
                  setPinnedLine(view.state.doc.lineAt(position).number);
                  if (prior?.view === view && prior.position !== position) {
                    view.dispatch({
                      selection: EditorSelection.cursor(prior.position),
                      effects: EditorView.scrollIntoView(prior.position, { y: "center" }),
                      annotations: Transaction.addToHistory.of(false),
                    });
                  }
                }}
              >
                {pinnedLine
                  ? "↔ L" + (startLine + pinnedLine - 1)
                  : isChinese
                    ? "标记行"
                    : "Pin line"}
              </button>
              {pinnedLine && (
                <button
                  type="button"
                  aria-label={isChinese ? "清除行标记" : "Clear line pin"}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    comparePosition.current = null;
                    setPinnedLine(undefined);
                  }}
                >
                  ×
                </button>
              )}
            </div>
          )}
          {onOpenSide && (
            <button onClick={onOpenSide} type="button">
              {isChinese ? "在右侧打开" : "Open on right"}
            </button>
          )}
          {onOpenFile && (
            <button onClick={onOpenFile} type="button">
              {isChinese ? "打开文件" : "Open file"}
            </button>
          )}
          <button
            onClick={() => {
              void copyPlainText(viewRef.current?.state.doc.toString() ?? content).then(
                () => showCopyResult(true, isChinese),
                () => showCopyResult(false, isChinese),
              );
            }}
            type="button"
          >
            {isChinese ? "复制" : "Copy"}
          </button>
          {onClose && (
            <button
              aria-label={isChinese ? "关闭右侧预览" : "Close right preview"}
              onClick={onClose}
              title={isChinese ? "关闭" : "Close"}
              type="button"
            >
              ×
            </button>
          )}
        </div>
      </header>
      <div className="code-file-preview__find">
        <FindBar find={find} locale={locale} readOnly={!editable} />
      </div>
      <div
        aria-label={
          editable
            ? isChinese
              ? "代码编辑器"
              : "Code editor"
            : isChinese
              ? "代码预览"
              : "Code preview"
        }
        aria-readonly={!editable}
        className="code-file-preview__editor"
        ref={hostRef}
      />
    </section>
  );
}
