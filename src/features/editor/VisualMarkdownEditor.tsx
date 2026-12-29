import { installImageCollection } from "../image-actions/imageInventory";
import { installAppend } from "../reading-marks/appendExcerpt";
import { ReadingSelection, type ReadingAction } from "./ReadingSelection";
import { boundedMarkdown } from "./boundedMarkdown";
import { DocumentProperties } from "./DocumentProperties";
import { createImageViewport } from "./imageViewport";
import {
  isActiveEditorSurface,
  scheduleInitialRestore,
  LONG_DOCUMENT_LENGTH,
  usesBoundedViewport,
} from "./editorSurface";
import { Crepe, CrepeFeature } from "@milkdown/crepe";
// The bundled cursor theme also styles every descendant on focus, even
// with the virtual cursor disabled. Keep the active features and style
// the gap and drop indicators locally.
import "@milkdown/crepe/theme/common/prosemirror.css";
import "@milkdown/crepe/theme/common/reset.css";
import "@milkdown/crepe/theme/common/code-mirror.css";
import "@milkdown/crepe/theme/common/link-tooltip.css";
import "@milkdown/crepe/theme/common/list-item.css";
import "@milkdown/crepe/theme/common/toolbar.css";
import "@milkdown/crepe/theme/common/table.css";
import "@milkdown/crepe/theme/common/latex.css";
import "@milkdown/crepe/theme/classic.css";
import { syntaxHighlighting } from "@codemirror/language";
import {
  EditorState as CodeMirrorState,
  Compartment,
  Prec,
  Transaction as CodeMirrorTransaction,
} from "@codemirror/state";
import { drawSelection, EditorView as CodeMirrorView } from "@codemirror/view";
import { CodeMirrorBlock, codeBlockConfig } from "@milkdown/kit/component/code-block";
import { listener } from "@milkdown/kit/plugin/listener";
import { uploadPlugin } from "@milkdown/kit/plugin/upload";
import {
  defaultValueCtx,
  editorStateOptionsCtx,
  editorViewCtx,
  nodeViewCtx,
  parserCtx,
  remarkPluginsCtx,
  remarkStringifyOptionsCtx,
  serializerCtx,
} from "@milkdown/kit/core";
import { Fragment, Slice, type Node as ProseMirrorNode } from "@milkdown/kit/prose/model";
import { GapCursor } from "@milkdown/kit/prose/gapcursor";
import { prepareGridPaste, type GridPaste } from "./tablePaste";
import { normalizeRichPaste } from "./richPaste";
import { installVisualClipboard, pasteFormats, pasteVisualText } from "./visualClipboard";
import { showCopyResult, copyPlainText } from "./copyFeedback";
import { labelLinkPreview } from "./linkPreviewLabel";
import { rebaseClipboard } from "./copiedLinks";
import { executeEditorContextMenuCommand } from "../context-menu/editorCommands";
import { closeHistory } from "@milkdown/kit/prose/history";
import { InputRule } from "@milkdown/kit/prose/inputrules";
import { Plugin, TextSelection } from "@milkdown/kit/prose/state";
import {
  columnResizing,
  deleteColumn as deleteTableColumn,
  deleteRow as deleteTableRow,
  deleteTable as deleteWholeTable,
} from "@milkdown/kit/prose/tables";
import type { EditorView } from "@milkdown/kit/prose/view";
import {
  createCodeBlockCommand,
  blockquoteKeymap,
  codeBlockKeymap,
  emphasisKeymap,
  emphasisStarInputRule,
  insertImageInputRule,
  headingIdGenerator,
  headingKeymap,
  htmlSchema,
  imageSchema,
  inlineCodeKeymap,
  insertHrCommand,
  toggleEmphasisCommand,
  toggleInlineCodeCommand,
  toggleStrongCommand,
  paragraphKeymap,
  strongKeymap,
  turnIntoTextCommand,
  wrapInBlockquoteCommand,
  wrapInBulletListCommand,
  wrapInHeadingCommand,
  wrapInOrderedListCommand,
} from "@milkdown/kit/preset/commonmark";
import {
  addColAfterCommand,
  addColBeforeCommand,
  addRowAfterCommand,
  addRowBeforeCommand,
  insertTableCommand,
  strikethroughKeymap,
  toggleStrikethroughCommand,
} from "@milkdown/kit/preset/gfm";
import { $inputRule, $prose, $view, callCommand } from "@milkdown/kit/utils";
import {
  type ReactNode,
  use,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import {
  codeFenceLanguagePrefix,
  matchingCodeFenceLanguages,
  type CodeFenceLanguage,
} from "./codeFenceCompletion";
import {
  markdownImagePath,
  prepareMarkdownImageSource,
  resolveMarkdownImageSource,
} from "./imageSource";
import { linkDispositionFromPointer, type LinkDisposition } from "./linkTarget";
import { codeHighlightStyle } from "./codeHighlightStyle";
import {
  readVisualHistory,
  rememberVisualHistory,
  OriginalSpelling,
  normalizedSource,
  type HistorySlot,
} from "./tabHistory";
import { createInlineMathView, type MathSizes } from "./inlineMathView";
import { longDocumentPlugin } from "./longDocumentPlugins";
import { VisualMarkdownSerializer } from "./visualMarkdownSerializer";
import type { VisualDocumentCache } from "./visualDocumentCache";
import { AppSettingsContext } from "../../app/settings/context";
import { createMermaidPreviewController, syncDiagramTools } from "./mermaidPreview";
import { renderMermaidSvg } from "./mermaidRenderer";
import { stableCodeBlockView } from "./stableCodeBlockView";
import { isOversizedInlineImagePaste } from "./pasteGuard";
import {
  clipboardImagePasteKind,
  installLocalImages,
  transientImageHtml,
  type ClipboardImagePasteKind,
  type EditorImageInsertRequest,
} from "./clipboardImage";
import { sourceParagraphChange } from "./sourceParagraphChange";
import {
  referenceSpelling,
  indexReferences,
  type ReferenceIndex,
} from "./referenceSpelling";
import { mergeCompositionChange } from "./sharedTextChange";
import { useLinkSuggestions } from "./LinkSuggestions";
import { linkQuery, type LinkCatalog } from "./linkCompletion";
import { matchesLinkEdits, type LinkEdit } from "../workspace/linkEdits";
import {
  semanticPositionFromVisualDocument,
  visualPositionFromSemantic,
  type EditorSemanticPosition,
  type EditorViewSnapshot,
  resolveViewRange,
} from "./semanticPosition";
import type { PreviewVisual } from "../viewer/model";
import { FindBar } from "../find/FindBar";
import { codeFindDecorations } from "../find/codeMirrorFind";
import { usePageFind } from "../find/usePageFind";
import { readingLayout } from "./readingLayout";
import { calloutType } from "./tableStatus";
import { TablePreview } from "./TablePreview";
import {
  tableForPreview,
  tableStatusView,
  WorkspaceResizableTableView,
} from "./tableStatusView";
import { readingHighlights, paintHighlights } from "../reading-marks/visualHighlights";
import { visualFindPlugin, visualFindTarget } from "../find/visualFind";
import { matchFormattingShortcut } from "../shortcuts/shortcuts";
import { frontMatter, joinFrontMatter } from "./frontMatter";
import { installSectionMove } from "../workspace/sectionMove";
import { normalizeMathDelimiters } from "../markdown-math/normalizeMathDelimiters";
import { formattingIsBlocked, useFormattingShortcuts } from "./useFormattingShortcuts";
import { trackTableTools } from "./tableToolsPosition";
import { installWrappingLinkEditor } from "./linkEditorField";
import {
  bindSelectionToolbar,
  labelSelectionToolbar,
  selectionToolbar,
} from "./selectionToolbar";
import { ImageReferenceDialog } from "../image-actions/ImageReferenceDialog";
import { isAssetImageSource, isSupportedImageAddress } from "../image-actions/imageActions";
import {
  imageEditTarget,
  registerImageNode,
  type ImageEditTarget,
} from "../image-actions/imageNodeEditing";
import "./VisualMarkdownEditor.css";

export interface VisualEditorSelectionRange {
  readonly from: number;
  readonly to: number;
}

export type VisualEditorViewSnapshot = EditorViewSnapshot;

export interface VisualEditorRevealRequest {
  readonly requestId: number;
  /** Original Markdown fragment, used to disambiguate duplicate heading slugs. */
  readonly anchor?: string;
  /** Prefer this over `position`: Markdown offsets and ProseMirror positions differ. */
  readonly headingText?: string;
  readonly headingIndex?: number;
  readonly imageSource?: string;
  readonly highlightFrom?: number;
  readonly onHighlightResolved?: (found: boolean) => void;
  /** Compatibility fallback for callers that only have a numeric location. */
  readonly position?: number;
  /** Maps a Markdown source location onto the rendered document. */
  readonly semanticPosition?: EditorSemanticPosition;
  /** False reveals a background tab without moving keyboard focus. */
  readonly focus?: boolean;
  /** Exact surface scroll restoration used by same-document history navigation. */
  readonly scrollTop?: number;
}

export type MarkdownEditorLocale = "zh-CN" | "en-US";

export const VISUAL_EDITOR_COMMAND_EVENT = "markdown-workspace:editor-command";

export type VisualEditorCommand =
  | "editImage"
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
  | "codeBlock"
  | "horizontalRule"
  | "toggleBold"
  | "toggleItalic"
  | "toggleStrike"
  | "toggleInlineCode"
  | "clearFormatting"
  | "insertTable"
  | "addRowBefore"
  | "addRowAfter"
  | "deleteRow"
  | "addColumnBefore"
  | "addColumnAfter"
  | "deleteColumn"
  | "alignTableLeft"
  | "alignTableCenter"
  | "alignTableRight"
  | "resizeTable"
  | "deleteTable";

export interface VisualEditorCommandDetail {
  readonly command: VisualEditorCommand;
  readonly target?: EventTarget | null;
  readonly rows?: number;
  readonly columns?: number;
}

export interface VisualMarkdownEditorProps {
  readonly onReadingAction?: (editor: HTMLElement, action: ReadingAction) => void;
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
  readonly autofocus?: boolean;
  readonly readOnly?: boolean;
  readonly codeWrap?: boolean;
  readonly initialView?: VisualEditorViewSnapshot;
  readonly surfaceActivation?: number;
  readonly locale?: MarkdownEditorLocale;
  readonly findRequest?: number;
  readonly onFindRequestConsumed?: (request: number) => void;
  readonly reveal?: VisualEditorRevealRequest;
  readonly showCodeLineNumbers?: boolean;
  readonly showTypingHints?: boolean;
  readonly onChange: (value: string) => void;
  readonly onImagePaste?: (
    selection: VisualEditorSelectionRange,
    kind?: ClipboardImagePasteKind,
  ) => Promise<string>;
  readonly imageInsertRequest?: EditorImageInsertRequest;
  readonly onImageInsertConsumed?: (id: number) => void;
  readonly onInternalLink?: (target: string, disposition: LinkDisposition) => void;
  readonly onPasteRejected?: (message: string) => void;
  readonly onPasteError?: (message: string) => void;
  readonly onOpenVisual?: (visual: PreviewVisual) => void;
  readonly onRevealConsumed?: (requestId: number) => void;
  readonly onViewChange?: (view: VisualEditorViewSnapshot) => void;
}

interface EditorMessages {
  readonly editorAriaLabel: string;
  readonly creationErrorTitle: string;
  readonly creationErrorFallback: string;
  readonly codeLanguageSearch: string;
  readonly codeNoResult: string;
  readonly codeCopy: string;
  readonly codePreview: string;
  readonly codePreviewLoading: string;
  readonly codeEditPreviewSource: string;
  readonly codeHidePreviewSource: string;
  readonly codeEditFormulaSource: string;
  readonly codeHideFormulaSource: string;
  readonly codePlainText: string;
  readonly image: string;
  readonly imageZoom: (title: string) => string;
  readonly imageUnavailable: string;
  readonly imageEditReference: string;
  readonly imageRemoveReference: string;
  readonly imagePasteUnavailable: string;
  readonly imagePasteFailed: string;
  readonly mermaidTitle: string;
  readonly mermaidOpen: string;
  readonly mermaidRenderFailed: string;
  readonly mermaidRendering: string;
  readonly oversizedPaste: string;
  readonly codeFenceLanguages: string;
  readonly codeFenceKeys: string;
  readonly insertTable: string;
  readonly tableGrid: string;
  readonly tableGridSize: (rows: number, columns: number) => string;
  readonly tableTools: string;
  readonly tableSize: string;
  readonly tableRows: string;
  readonly tableColumns: string;
  readonly applyTableSize: string;
  readonly alignTableLeft: string;
  readonly alignTableCenter: string;
  readonly alignTableRight: string;
  readonly addTableRow: string;
  readonly deleteTableRow: string;
  readonly addTableColumn: string;
  readonly deleteTableColumn: string;
}

const EDITOR_MESSAGES: Record<MarkdownEditorLocale, EditorMessages> = {
  "zh-CN": {
    editorAriaLabel: "Markdown 可视化编辑器",
    creationErrorTitle: "可视化编辑器没有启动",
    creationErrorFallback: "可视化编辑器启动失败",
    codeLanguageSearch: "搜索代码语言",
    codeNoResult: "未找到匹配语言",
    codeCopy: "复制",
    codePreview: "预览",
    codePreviewLoading:
      '<div class="visual-mermaid-preview visual-mermaid-preview--loading">正在渲染图表…</div>',
    codeEditPreviewSource: "编辑源码",
    codeHidePreviewSource: "隐藏源码",
    codeEditFormulaSource: "编辑公式源码",
    codeHideFormulaSource: "隐藏公式源码",
    codePlainText: "纯文本",
    image: "图片",
    imageZoom: (title) => `放大查看：${title}`,
    imageUnavailable: "图片不存在或无法加载",
    imageEditReference: "编辑引用…",
    imageRemoveReference: "删除引用",
    imagePasteUnavailable: "图片粘贴尚未启用",
    imagePasteFailed: "图片没有保存",
    mermaidTitle: "Mermaid 图表",
    mermaidOpen: "放大查看",
    mermaidRenderFailed: "图表渲染失败",
    mermaidRendering: "正在渲染图表…",
    oversizedPaste: "这段粘贴内容包含很大的内嵌图片数据，已阻止以避免编辑器卡死。",
    codeFenceLanguages: "代码语言",
    codeFenceKeys: "↑↓ 选择 · Enter/Tab 创建 · Esc 关闭",
    insertTable: "插入表格",
    tableGrid: "选择表格大小",
    tableGridSize: (rows, columns) => `${rows} 行 × ${columns} 列`,
    tableTools: "表格工具",
    tableSize: "调整表格大小",
    tableRows: "行数（含表头）",
    tableColumns: "列数",
    applyTableSize: "应用",
    alignTableLeft: "左对齐当前列",
    alignTableCenter: "居中对齐当前列",
    alignTableRight: "右对齐当前列",
    addTableRow: "在下方添加行",
    deleteTableRow: "删除当前行",
    addTableColumn: "在右侧添加列",
    deleteTableColumn: "删除当前列",
  },
  "en-US": {
    editorAriaLabel: "Markdown visual editor",
    creationErrorTitle: "The visual editor did not start",
    creationErrorFallback: "The visual editor failed to start",
    codeLanguageSearch: "Search code languages",
    codeNoResult: "No matching language",
    codeCopy: "Copy",
    codePreview: "Preview",
    codePreviewLoading:
      '<div class="visual-mermaid-preview visual-mermaid-preview--loading">Rendering diagram…</div>',
    codeEditPreviewSource: "Edit diagram source",
    codeHidePreviewSource: "Hide diagram source",
    codeEditFormulaSource: "Edit formula source",
    codeHideFormulaSource: "Hide formula source",
    codePlainText: "Plain text",
    image: "Image",
    imageZoom: (title) => `Zoom image: ${title}`,
    imageUnavailable: "Image missing or unavailable",
    imageEditReference: "Edit reference…",
    imageRemoveReference: "Remove reference",
    imagePasteUnavailable: "Image paste is not enabled",
    imagePasteFailed: "The image was not saved",
    mermaidTitle: "Mermaid diagram",
    mermaidOpen: "Zoom diagram",
    mermaidRenderFailed: "Diagram rendering failed",
    mermaidRendering: "Rendering diagram…",
    oversizedPaste: "This paste contains a very large embedded image and was blocked.",
    codeFenceLanguages: "Code languages",
    codeFenceKeys: "↑↓ Select · Enter/Tab create · Esc close",
    insertTable: "Insert table",
    tableGrid: "Choose table size",
    tableGridSize: (rows, columns) => `${rows} rows × ${columns} columns`,
    tableTools: "Table tools",
    tableSize: "Resize table",
    tableRows: "Rows incl. header",
    tableColumns: "Columns",
    applyTableSize: "Apply",
    alignTableLeft: "Align current column left",
    alignTableCenter: "Align current column center",
    alignTableRight: "Align current column right",
    addTableRow: "Add row below",
    deleteTableRow: "Delete current row",
    addTableColumn: "Add column after",
    deleteTableColumn: "Delete current column",
  },
};

const TABLE_MIN_ROWS = 2;
const TABLE_MIN_COLUMNS = 1;
const TABLE_MAX_ROWS = 8;
const TABLE_MAX_COLUMNS = 8;
const TABLE_GRID_ROWS = TABLE_MAX_ROWS - TABLE_MIN_ROWS + 1;
const TABLE_GRID_COLUMNS = TABLE_MAX_COLUMNS - TABLE_MIN_COLUMNS + 1;
const TABLE_RESIZE_MAX_ROWS = 99;
const TABLE_RESIZE_MAX_COLUMNS = 32;

type TableAlignment = "left" | "center" | "right";

interface SelectedTableSnapshot {
  readonly tablePosition: number;
  readonly alignment: TableAlignment;
  readonly columns: number;
  readonly rows: number;
}

interface SelectedTableContext extends SelectedTableSnapshot {
  readonly rowIndex: number;
  readonly columnIndex: number;
  readonly table: ProseMirrorNode;
}

const workspaceTableColumnResizing = $prose(() =>
  columnResizing({
    View: WorkspaceResizableTableView,
    cellMinWidth: 112,
    defaultCellMinWidth: 120,
    handleWidth: 8,
  }),
);

// Retain nearby blocks briefly for reversals without keeping several screens
// of live CodeMirror views and their scroll listeners during a long fling.
CodeMirrorBlock.TEARDOWN_DELAY = 1000;

// Crepe defaults to oneDark. Supplying a token-based CodeMirror theme here
// keeps active lines, gutters, selections and syntax colors in the same paper
// palette instead of trying to paint over a dark editor with fragile CSS.
const codeBlockTheme = [
  CodeMirrorView.theme(
    {
      "&": {
        color: "var(--ink-800)",
        backgroundColor: "var(--paper-2)",
      },
      ".cm-content": {
        caretColor: "var(--accent-600)",
      },
      ".cm-cursor, .cm-dropCursor": {
        borderLeftColor: "var(--accent-600)",
      },
      "&.cm-focused .cm-selectionBackground, .cm-selectionBackground": {
        backgroundColor: "var(--selection)",
      },
      "&:not(.cm-focused) .cm-selectionLayer": {
        visibility: "hidden",
      },
      "&:not(.cm-focused) .cm-selectionMatch": {
        backgroundColor: "transparent",
      },
      ".cm-content ::selection": {
        color: "var(--selection-ink)",
        backgroundColor: "var(--selection)",
      },
      ".cm-gutterElement.cm-activeLineGutter": { color: "var(--code-line-number-active)" },
      ".cm-activeLine, .cm-activeLineGutter": {
        backgroundColor: "transparent",
      },
      '[data-read-only="false"] &.cm-focused .cm-activeLine': {
        backgroundColor: "var(--code-active-line)",
      },
      ".cm-gutters": {
        color: "var(--ink-500)",
        backgroundColor: "var(--paper-2)",
        borderRight: "1px solid var(--line-200)",
      },
      '[data-read-only="false"] &.cm-focused .cm-activeLineGutter': {
        color: "var(--code-line-number-active)",
        backgroundColor: "var(--code-active-gutter)",
      },
      ".cm-foldPlaceholder": {
        color: "var(--ink-500)",
        backgroundColor: "var(--paper-3)",
        border: "0",
      },
    },
    { dark: false },
  ),
  syntaxHighlighting(codeHighlightStyle),
];

const hideCodeBlockGutters = CodeMirrorView.theme({
  ".cm-gutters": {
    display: "none",
  },
});

interface CodeFenceTypingCompletion {
  readonly prefix: string;
  readonly suggestions: readonly CodeFenceLanguage[];
  readonly selectedIndex: number;
  readonly left: number;
  readonly top: number;
}

function codeFenceTypingCompletion(
  view: EditorView,
  scroller: HTMLElement,
): CodeFenceTypingCompletion | null {
  if (view.composing) return null;
  const selection = view.state.selection;
  if (!selection.empty || selection.$from.parent.type.name !== "paragraph") return null;

  const paragraph = selection.$from.parent.textContent;
  const prefix = codeFenceLanguagePrefix(paragraph);
  if (prefix === null) return null;
  const suggestions = matchingCodeFenceLanguages(prefix);
  if (suggestions.length === 0) return null;

  try {
    const caret = view.coordsAtPos(selection.head);
    const bounds = scroller.getBoundingClientRect();
    return {
      prefix,
      suggestions,
      selectedIndex: 0,
      left: Math.max(18, caret.left - bounds.left + scroller.scrollLeft),
      top: Math.max(18, caret.bottom - bounds.top + scroller.scrollTop + 7),
    };
  } catch {
    return null;
  }
}

function createCodeBlockFromFenceQuery(view: EditorView, language: string): boolean {
  if (view.composing) return false;
  const selection = view.state.selection;
  if (!selection.empty || selection.$from.parent.type.name !== "paragraph") return false;
  if (codeFenceLanguagePrefix(selection.$from.parent.textContent) === null) return false;
  const codeBlock = view.state.schema.nodes.code_block;
  if (!codeBlock) return false;

  const paragraphPosition = selection.$from.before();
  const contentStart = selection.$from.start();
  const contentEnd = selection.$from.end();
  try {
    const transaction = view.state.tr
      .delete(contentStart, contentEnd)
      .setNodeMarkup(paragraphPosition, codeBlock, { language });
    transaction.setSelection(TextSelection.create(transaction.doc, contentStart));
    view.dispatch(transaction.scrollIntoView());
    view.focus();
    return true;
  } catch {
    return false;
  }
}

function visualViewportPosition(
  view: EditorView,
  scroller: HTMLElement,
  preferParagraph = false,
): number | null {
  try {
    const bounds = scroller.getBoundingClientRect();
    const coordinates = {
      left:
        bounds.left +
        (preferParagraph ? bounds.width / 2 : Math.min(120, bounds.width / 2)),
      top: bounds.top + Math.max(20, Math.min(bounds.height / 2, 180)),
    };
    const pos = view.posAtCoords(coordinates)?.pos;
    if (preferParagraph) {
      for (const delta of [0, -24, 24, -48, 48, -80, 80, 120]) {
        const top = coordinates.top + delta;
        if (top <= bounds.top || top >= bounds.bottom) continue;
        const at = delta ? view.posAtCoords({ ...coordinates, top })?.pos : pos;
        if (at !== undefined && view.state.doc.resolve(at).parent.type.name === "paragraph")
          return at;
      }
    }
    return pos ?? null;
  } catch {
    return null;
  }
}

function visualSnapshot(
  view: EditorView,
  scroller: HTMLElement,
  viewport = false,
  deferViewport = false,
): EditorViewSnapshot {
  const { doc, selection } = view.state;
  const { from, to, head } = selection;
  const range =
    !viewport && selection instanceof TextSelection && to > from && to - from <= 4096;
  const scrollTop = scroller.scrollTop;
  const readingPoint = () => {
    const position =
      !view.isDestroyed && view.state.doc === doc && isActiveEditorSurface(scroller)
        ? visualViewportPosition(view, scroller)
        : null;
    return semanticPositionFromVisualDocument(doc, position ?? from, "viewport");
  };
  return {
    scrollTop,
    selectionFrom: from,
    selectionTo: to,
    backward: head < to,
    viewport,
    ...(viewport && deferViewport
      ? { readViewport: readingPoint }
      : {
          semanticPosition: viewport
            ? readingPoint()
            : semanticPositionFromVisualDocument(doc, from),
        }),
    semanticEnd: range ? semanticPositionFromVisualDocument(doc, to) : undefined,
    selectionText: range ? doc.textBetween(from, to, "\n", "\uFFFC") : undefined,
  };
}

function restoreVisualView(
  view: EditorView,
  scroller: HTMLElement,
  snapshot: EditorViewSnapshot | undefined,
  focus: boolean,
) {
  const { doc } = view.state;
  const { anchor, head } = resolveViewRange(
    snapshot,
    (p) => visualPositionFromSemantic(doc, p),
    (from, to) => doc.textBetween(from, to, "\n", "\uFFFC"),
  );
  const selection = selectionFor(view, anchor, head);
  view.dispatch(view.state.tr.setSelection(selection));
  if (focus) view.focus();
  if (!snapshot?.semanticPosition) {
    scroller.scrollTop = snapshot?.scrollTop ?? 0;
  } else {
    if (!snapshot.viewport) scroller.scrollTop = snapshot.scrollTop;
    const bounds = scroller.getBoundingClientRect();
    if (!bounds.height) return;
    const target = view.coordsAtPos(selection.head);
    // A mapped caret may already be visible in the retained view. Aligning
    // it to a fixed margin then causes a jump even on a nearly empty page.
    if (!snapshot.viewport && target.top >= bounds.top && target.bottom <= bounds.bottom)
      return;
    const margin = Math.min(bounds.height / 2, snapshot.viewport ? 180 : 80);
    scroller.scrollTop += target.top - bounds.top - margin;
  }
}

function readableError(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

// Milkdown normally fills heading IDs with one setNodeMarkup step per
// heading after mounting. Seed them in a single immutable walk instead.
// The stock plugin still owns all later edits and composition handling.
function prepareLongDocument(
  doc: ProseMirrorNode,
  getId: (node: ProseMirrorNode) => string,
) {
  const counts = new Map<string, number>();
  const { heading, paragraph } = doc.type.schema.nodes;
  function visit(node: ProseMirrorNode): ProseMirrorNode {
    if (node.type === heading && node.textContent.trim()) {
      const base = getId(node);
      const n = (counts.get(base) ?? 0) + 1;
      counts.set(base, n);
      const id = n === 1 ? base : base + "-#" + n;
      if (node.attrs.id !== id)
        return node.type.create({ ...node.attrs, id }, node.content, node.marks);
    }
    if (node.isLeaf || node.inlineContent) return node;
    let children: ProseMirrorNode[] | undefined;
    node.forEach((child, _, index) => {
      const next = visit(child);
      if (next !== child) {
        children ??= node.content.content.slice();
        children[index] = next;
      }
    });
    return children ? node.copy(Fragment.fromArray(children)) : node;
  }
  const initial = visit(doc);
  // The initial heading transaction also ran Milkdown's trailing plugin.
  // Keep the same editable landing point after a final fence or table.
  const last = initial.lastChild;
  if (
    initial !== doc &&
    last &&
    paragraph &&
    last.type !== paragraph &&
    last.type !== heading
  )
    return initial.copy(initial.content.append(Fragment.from(paragraph.create())));
  return initial;
}

function onlyAddsEmptyTrailingParagraph(
  previousDocument: ProseMirrorNode,
  currentDocument: ProseMirrorNode,
): boolean {
  if (currentDocument.childCount !== previousDocument.childCount + 1) return false;
  const trailing = currentDocument.lastChild;
  if (!trailing || trailing.type.name !== "paragraph" || trailing.content.size !== 0) {
    return false;
  }

  for (let index = 0; index < previousDocument.childCount; index += 1) {
    if (!previousDocument.child(index).eq(currentDocument.child(index))) return false;
  }
  return true;
}

function withoutEditorTrailingParagraph(document: ProseMirrorNode): ProseMirrorNode {
  const trailing = document.lastChild;
  if (
    document.childCount < 2 ||
    !trailing ||
    trailing.type.name !== "paragraph" ||
    trailing.content.size !== 0
  ) {
    return document;
  }
  const preceding = document.child(document.childCount - 2);
  if (preceding.type.name === "paragraph" || preceding.type.name === "heading") {
    return document;
  }
  return document.copy(document.content.cut(0, document.content.size - trailing.nodeSize));
}

function imagePayloadFromUploadResult(
  result: string,
  invalidMessage: string,
): {
  readonly alt: string;
  readonly src: string;
  readonly title: string;
} {
  const value = result.trim();
  const markdownImage = /^!\[([^\]\r\n]*)\]\(\s*(<[^>\r\n]+>|\S+)\s*\)$/u.exec(value);
  if (markdownImage?.[2]) {
    const target = markdownImage[2];
    return {
      alt: markdownImage[1] ?? "",
      src: target.startsWith("<") && target.endsWith(">") ? target.slice(1, -1) : target,
      title: "",
    };
  }

  // Supporting a direct URL keeps this adapter useful if the host later returns
  // the asset URI instead of the complete Markdown image expression.
  if (value && !/\s/u.test(value) && !value.startsWith("![")) {
    return { alt: "", src: value, title: "" };
  }
  throw new Error(invalidMessage);
}

function visualImageView(
  documentLocation: { imageBase: string; images: Set<() => void> },
  viewport: ReturnType<typeof createImageViewport>,
  messages: EditorMessages,
  isDisposed: () => boolean,
  onEditReference: (target: ImageEditTarget) => void,
) {
  return $view(imageSchema.node, () => (initialNode, view, getPos) => {
    const dom = document.createElement("span");
    dom.className = "visual-markdown-image";
    dom.contentEditable = "false";

    let placeholder: HTMLSpanElement | null = null;
    let sourceRevision = 0;
    let destroyed = false;
    let image: HTMLImageElement | null = null;
    let previousSource: string | null = null;
    let previousResolvedSource: string | undefined;
    let currentNode = initialNode;
    let unregister = () => {};
    let unobserve: (() => void) | undefined;
    const illustrate = viewport.includes(initialNode);

    const currentTarget = () =>
      !destroyed && !isDisposed() && image && view.editable
        ? imageEditTarget(image, view)
        : null;
    // Long notes often contain hundreds of images. Allocate the recovery
    // controls and their listeners only for references that actually fail.
    const createPlaceholder = () => {
      const placeholder = document.createElement("span");
      placeholder.className = "visual-markdown-image__placeholder";
      placeholder.setAttribute("role", "group");
      placeholder.setAttribute("aria-label", messages.imageUnavailable);
      const status = document.createElement("span");
      status.className = "visual-markdown-image__status";
      status.textContent = messages.imageUnavailable;
      const path = document.createElement("span");
      path.className = "visual-markdown-image__path";
      const actions = document.createElement("span");
      actions.className = "visual-markdown-image__actions";
      const edit = document.createElement("button");
      edit.type = "button";
      edit.textContent = messages.imageEditReference;
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = messages.imageRemoveReference;
      actions.append(edit, remove);
      placeholder.append(status, path, actions);
      path.textContent = String(currentNode.attrs.src ?? "");
      dom.append(placeholder);

      edit.addEventListener("click", () => {
        const target = currentTarget();
        if (target && target.node.eq(currentNode)) onEditReference(target);
      });
      remove.addEventListener("click", () => {
        const target = currentTarget();
        const position = target?.getPos();
        if (!target || !target.node.eq(currentNode) || typeof position !== "number") return;
        const transaction = closeHistory(
          view.state.tr.delete(position, position + target.node.nodeSize),
        );
        transaction.setSelection(
          TextSelection.near(
            transaction.doc.resolve(Math.min(position, transaction.doc.content.size)),
          ),
        );
        view.dispatch(transaction);
        view.focus();
      });
      placeholder.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
      return placeholder;
    };

    const showUnavailable = (unavailable: boolean) => {
      if (unavailable) placeholder ??= createPlaceholder();
      else if (placeholder) {
        placeholder.remove();
        placeholder = null;
      }
      if (image && image.hidden !== unavailable) image.hidden = unavailable;
      dom.classList.toggle("visual-markdown-image--unavailable", unavailable);
    };

    const bind = (node: typeof initialNode) => {
      const documentPath = documentLocation.imageBase;
      currentNode = node;
      const source = String(node.attrs.src ?? "");
      const alt = String(node.attrs.alt ?? "");
      const title = String(node.attrs.title ?? "");

      const resolvedSource = resolveMarkdownImageSource(documentPath, source);
      if (
        source !== previousSource ||
        resolvedSource !== previousResolvedSource ||
        !image
      ) {
        // A folder rename reloads the same relative image. Reserve its old
        // intrinsic size until load to avoid clamping scrollTop near the end.
        const reserve = image && previousSource === source ? image : null;
        previousResolvedSource = resolvedSource;
        previousSource = source;
        const revision = ++sourceRevision;
        unobserve?.();
        unobserve = undefined;
        unregister();
        if (image) {
          image.onload = image.onerror = null;
          image.remove();
        }
        // Keep each request on its own element: a late load/error for an old
        // source must never change the next reference's placeholder state.
        const loadingImage = document.createElement("img");
        if (reserve) {
          const width = reserve.naturalWidth || Number(reserve.getAttribute("width"));
          const height = reserve.naturalHeight || Number(reserve.getAttribute("height"));
          if (width && height) {
            loadingImage.width = width;
            loadingImage.height = height;
          }
        }
        image = loadingImage;
        image.className = "visual-markdown-image__content";
        image.decoding = "async";
        const managed = illustrate && !!markdownImagePath(documentPath, source);
        dom.classList.toggle("visual-markdown-image--illustration", !!managed);
        image.loading = managed ? "eager" : "lazy";
        image.draggable = false;
        image.tabIndex = 0;
        image.setAttribute("role", "button");
        dom.prepend(image);
        unregister = registerImageNode(image, { view, getPos });
        showUnavailable(false);
        const isCurrent = () => !destroyed && !isDisposed() && revision === sourceRevision;
        const loaded = () => {
          if (!isCurrent()) return;
          loadingImage.removeAttribute("width");
          loadingImage.removeAttribute("height");
          showUnavailable(false);
        };
        const failed = () => {
          if (isCurrent()) showUnavailable(true);
        };
        image.dataset.visualImageSource = resolvedSource;
        let attempt = 0;
        const start = () => {
          if (!isCurrent() || placeholder) return;
          const ticket = ++attempt;
          loadingImage.onload = () => {
            if (ticket === attempt) loaded();
          };
          loadingImage.onerror = () => {
            if (ticket === attempt) failed();
          };
          if (isAssetImageSource(resolvedSource)) {
            loadingImage.crossOrigin = "anonymous";
            // Authorize only a nearby local asset. An old grant must not
            // restart loading after a fling, folder rename or tab close.
            void prepareMarkdownImageSource(documentPath, source)
              .then((preparedSource) => {
                if (!isCurrent() || ticket !== attempt) return;
                if (!preparedSource) return failed();
                loadingImage.dataset.visualImageSource = preparedSource;
                loadingImage.setAttribute("src", preparedSource);
              })
              .catch(() => {
                if (ticket === attempt) failed();
              });
          } else if (resolvedSource) loadingImage.setAttribute("src", resolvedSource);
          else failed();
        };
        if (managed) {
          unobserve = viewport.observe(dom, {
            start,
            release() {
              attempt++;
              loadingImage.onload = loadingImage.onerror = null;
              loadingImage.removeAttribute("src");
            },
          });
        } else start();
      }
      image.alt = alt;
      if (title) image.title = title;
      else image.removeAttribute("title");
      image.dataset.visualImageReference = source;
      image.dataset.visualImageDocument = documentPath;
      const imageTitle = alt || title || messages.image;
      image.dataset.visualImageTitle = imageTitle;
      image.setAttribute("aria-label", messages.imageZoom(imageTitle));
    };

    bind(initialNode);
    const rebind = () => bind(currentNode);
    documentLocation.images.add(rebind);
    return {
      dom,
      ignoreMutation(mutation) {
        // This leaf's loading UI is a projection, never editable document text.
        return mutation.type !== "selection";
      },
      stopEvent(event) {
        return (
          (event.target instanceof Node && !!placeholder?.contains(event.target)) ||
          event.type === "contextmenu" ||
          (event instanceof MouseEvent &&
            event.type === "mousedown" &&
            (event.button === 2 || (event.button === 0 && event.ctrlKey)))
        );
      },
      destroy() {
        destroyed = true;
        sourceRevision++;
        unobserve?.();
        documentLocation.images.delete(rebind);
        if (image) image.onload = image.onerror = null;
        unregister();
      },
      update(updatedNode) {
        if (updatedNode.type !== initialNode.type) return false;
        bind(updatedNode);
        return true;
      },
      selectNode() {
        dom.classList.add("visual-markdown-image--selected");
      },
      deselectNode() {
        dom.classList.remove("visual-markdown-image--selected");
      },
    };
  });
}

function normalizeHeadingText(value: string): string {
  return value
    .replace(/^\s*#{1,6}\s*/u, "")
    .replace(/\s+/gu, " ")
    .trim();
}

function markdownHeadingSlug(value: string): string {
  return normalizeHeadingText(value)
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, "")
    .replace(/\s+/gu, "-")
    .replace(/-+/gu, "-");
}

function anchorSlug(anchor: string | undefined): string {
  if (!anchor) return "";
  let decoded = anchor.replace(/^#/u, "");
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    // Keep a malformed literal fragment; it may still match a literal heading slug.
  }
  return markdownHeadingSlug(decoded);
}

function selectionFor(view: EditorView, from: number, to = from) {
  const max = view.state.doc.content.size;
  const anchor = Math.max(0, Math.min(from, max));
  const head = Math.max(0, Math.min(to, max));
  return TextSelection.between(
    view.state.doc.resolve(anchor),
    view.state.doc.resolve(head),
  );
}

function selectionIsInTable(view: EditorView): boolean {
  return selectedTableContext(view) !== null;
}

function tableAlignment(value: unknown): TableAlignment {
  return value === "center" || value === "right" ? value : "left";
}

function selectedTableContext(view: EditorView): SelectedTableContext | null {
  const { $from } = view.state.selection;
  let tableDepth = -1;
  let cellDepth = -1;
  for (let depth = $from.depth; depth >= 0; depth -= 1) {
    const name = $from.node(depth).type.name;
    if (cellDepth < 0 && (name === "table_header" || name === "table_cell")) {
      cellDepth = depth;
    }
    if (name === "table") {
      tableDepth = depth;
      break;
    }
  }
  if (tableDepth < 0 || cellDepth < 0) return null;

  const table = $from.node(tableDepth);
  // The resolved position already has the row and cell indices, even in
  // the last row of a long table. Do not walk the earlier rows on input.
  const cell = $from.node(cellDepth);
  return {
    alignment: tableAlignment(cell.attrs.alignment),
    rowIndex: $from.index(tableDepth),
    columnIndex: $from.index(cellDepth - 1),
    columns: table.firstChild?.childCount ?? 0,
    rows: table.childCount,
    table,
    tablePosition: $from.before(tableDepth),
  };
}

function selectedTableSnapshot(view: EditorView): SelectedTableSnapshot | null {
  const context = selectedTableContext(view);
  if (!context) return null;
  return {
    tablePosition: context.tablePosition,
    alignment: context.alignment,
    columns: context.columns,
    rows: context.rows,
  };
}

function alignSelectedTableColumn(view: EditorView, alignment: TableAlignment): boolean {
  const context = selectedTableContext(view);
  if (!context || context.columns === 0) return false;

  const transaction = view.state.tr;
  let changed = false;
  let rowPosition = context.tablePosition + 1;
  for (let rowIndex = 0; rowIndex < context.table.childCount; rowIndex += 1) {
    const row = context.table.child(rowIndex);
    if (context.columnIndex >= row.childCount) return false;
    let cellPosition = rowPosition + 1;
    for (let columnIndex = 0; columnIndex < context.columnIndex; columnIndex += 1) {
      cellPosition += row.child(columnIndex).nodeSize;
    }
    const cell = row.child(context.columnIndex);
    if (tableAlignment(cell.attrs.alignment) !== alignment) {
      transaction.setNodeMarkup(cellPosition, undefined, {
        ...cell.attrs,
        alignment,
      });
      changed = true;
    }
    rowPosition += row.nodeSize;
  }
  if (!changed) return true;
  view.dispatch(transaction);
  return true;
}

function resizeSelectedTable(
  view: EditorView,
  requestedRows: number | undefined,
  requestedColumns: number | undefined,
): boolean {
  const context = selectedTableContext(view);
  if (!context) return false;
  const rows = clampedTableDimension(
    requestedRows,
    TABLE_MIN_ROWS,
    TABLE_RESIZE_MAX_ROWS,
    context.rows,
  );
  const columns = clampedTableDimension(
    requestedColumns,
    TABLE_MIN_COLUMNS,
    TABLE_RESIZE_MAX_COLUMNS,
    context.columns,
  );
  if (rows === context.rows && columns === context.columns) return true;

  const headerRowType = view.state.schema.nodes.table_header_row;
  const rowType = view.state.schema.nodes.table_row;
  const headerCellType = view.state.schema.nodes.table_header;
  const cellType = view.state.schema.nodes.table_cell;
  if (!headerRowType || !rowType || !headerCellType || !cellType) return false;

  const header = context.table.firstChild;
  const alignments = Array.from({ length: columns }, (_, columnIndex) =>
    tableAlignment(
      header && columnIndex < header.childCount
        ? header.child(columnIndex).attrs.alignment
        : undefined,
    ),
  );
  const nextRows: ProseMirrorNode[] = [];
  for (let rowIndex = 0; rowIndex < rows; rowIndex += 1) {
    const existingRow =
      rowIndex < context.table.childCount ? context.table.child(rowIndex) : undefined;
    const nextCells: ProseMirrorNode[] = [];
    for (let columnIndex = 0; columnIndex < columns; columnIndex += 1) {
      const existingCell =
        existingRow && columnIndex < existingRow.childCount
          ? existingRow.child(columnIndex)
          : undefined;
      const expectedCellType = rowIndex === 0 ? headerCellType : cellType;
      const attrs = {
        ...(existingCell?.attrs ?? {}),
        alignment: alignments[columnIndex],
      };
      const cell = existingCell
        ? expectedCellType.createAndFill(attrs, existingCell.content)
        : expectedCellType.createAndFill(attrs);
      if (!cell) return false;
      nextCells.push(cell);
    }
    const expectedRowType = rowIndex === 0 ? headerRowType : rowType;
    const nextRow = expectedRowType.createAndFill(existingRow?.attrs, nextCells);
    if (!nextRow) return false;
    nextRows.push(nextRow);
  }

  const nextTable = context.table.type.createAndFill(context.table.attrs, nextRows);
  if (!nextTable) return false;
  const transaction = view.state.tr.replaceWith(
    context.tablePosition,
    context.tablePosition + context.table.nodeSize,
    nextTable,
  );
  // Resizing replaces the table. Keep the caret in the same cell (or
  // nearest surviving one) without revealing the first row of a tall table.
  const row = Math.min(context.rowIndex, rows - 1);
  const column = Math.min(context.columnIndex, columns - 1);
  let pos = context.tablePosition + 3;
  for (let i = 0; i < row; i++) pos += nextRows[i]!.nodeSize;
  for (let i = 0; i < column; i++) pos += nextRows[row]!.child(i).nodeSize;
  transaction.setSelection(TextSelection.near(transaction.doc.resolve(pos)));
  view.dispatch(transaction);
  return true;
}

function selectionIsInTableHeaderRow(view: EditorView): boolean {
  const { $from } = view.state.selection;
  for (let depth = $from.depth; depth >= 0; depth -= 1) {
    if ($from.node(depth).type.name === "table_header_row") return true;
  }
  return false;
}

function deleteSelectedGfmTableRow(view: EditorView): boolean {
  if (!selectionIsInTableHeaderRow(view)) {
    return deleteTableRow(view.state, view.dispatch);
  }

  const { $from } = view.state.selection;
  let tableDepth = -1;
  for (let depth = $from.depth; depth >= 0; depth -= 1) {
    if ($from.node(depth).type.name === "table") {
      tableDepth = depth;
      break;
    }
  }
  if (tableDepth < 0) return false;

  const table = $from.node(tableDepth);
  // GFM requires one dedicated header plus at least one data row. Removing
  // the header from the smallest valid table therefore removes the table.
  if (table.childCount <= 2) {
    return deleteWholeTable(view.state, view.dispatch);
  }

  const header = table.child(0);
  const firstDataRow = table.child(1);
  const headerRowType = view.state.schema.nodes.table_header_row;
  const headerCellType = view.state.schema.nodes.table_header;
  if (!headerRowType || !headerCellType) return false;

  const promotedCells: ProseMirrorNode[] = [];
  firstDataRow.forEach((cell) => {
    promotedCells.push(headerCellType.create(cell.attrs, cell.content));
  });
  const promotedHeader = headerRowType.create(firstDataRow.attrs, promotedCells);
  const tableStart = $from.before(tableDepth) + 1;
  const transaction = view.state.tr.replaceWith(
    tableStart,
    tableStart + header.nodeSize + firstDataRow.nodeSize,
    promotedHeader,
  );
  view.dispatch(transaction);
  return true;
}

function clampedTableDimension(
  value: number | undefined,
  minimum: number,
  maximum: number,
  fallback: number,
): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.max(minimum, Math.min(maximum, Math.round(value)));
}

function markCurrentListItemAsTask(view: EditorView): boolean {
  const { $from } = view.state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth);
    if (node.type.name !== "list_item") continue;
    if (node.attrs.checked === false) return true;
    view.dispatch(
      view.state.tr.setNodeMarkup($from.before(depth), undefined, {
        ...node.attrs,
        checked: false,
      }),
    );
    return true;
  }
  return false;
}

function clearCurrentFormatting(crepe: Crepe, view: EditorView): boolean {
  const { from, to, empty } = view.state.selection;
  const transaction = view.state.tr;
  if (empty) transaction.setStoredMarks([]);
  else transaction.removeMark(from, to);
  view.dispatch(transaction);
  // Match a conventional "clear formatting" action by also returning the
  // selected text block to a paragraph. Both transactions participate in the
  // normal ProseMirror history and remain undoable.
  crepe.editor.action(callCommand(turnIntoTextCommand.key));
  return true;
}

function liftQuote(view: EditorView, paragraph: boolean) {
  const { $from, $to } = view.state.selection;
  const range = $from.blockRange($to);
  if (!range || range.parent.type.name !== "blockquote") return false;
  const tr = closeHistory(view.state.tr).lift(range, range.depth - 1);
  if (paragraph)
    tr.setBlockType(tr.selection.from, tr.selection.to, view.state.schema.nodes.paragraph!);
  view.dispatch(tr);
  return true;
}

// InputRules limits the lookbehind to the current text block. Only parse a
// complete suffix, using the same Markdown parser and schema as file open.
function inlineReferenceRule() {
  return $inputRule(
    (ctx) =>
      new InputRule(
        /!?\[[^[\]\n\ufffc]*\]\([^()\n\ufffc]*(?:\([^()\n\ufffc]*\)[^()\n\ufffc]*)*\)$/u,
        (state, match, start, end) => {
          const before = state.doc.resolve(start);
          if (
            before.parentOffset &&
            /[\\[!]/u.test(
              before.parent.textBetween(before.parentOffset - 1, before.parentOffset),
            )
          )
            return null;
          if (before.marks().some((mark) => mark.type.name === "link")) return null;
          const parsed = ctx.get(parserCtx)(match[0]);
          const block = parsed.firstChild;
          const node = block?.firstChild;
          if (
            parsed.childCount !== 1 ||
            block?.type.name !== "paragraph" ||
            block.childCount !== 1 ||
            !node
          )
            return null;
          const link = node.marks.find((mark) => mark.type.name === "link");
          if (match[0].startsWith("!")) {
            if (node.type.name !== "image" || !isSupportedImageAddress(node.attrs.src))
              return null;
          } else {
            if (
              !node.isText ||
              !link ||
              !link.attrs.href ||
              (!/^(?:#|mailto:)/iu.test(link.attrs.href) &&
                !isSupportedImageAddress(link.attrs.href))
            )
              return null;
          }
          const tr = state.tr.replaceWith(
            start,
            end,
            node.mark([...before.marks(), ...node.marks]),
          );
          return tr
            .setSelection(TextSelection.create(tr.doc, start + node.nodeSize))
            .setStoredMarks(before.marks());
        },
      ),
  );
}

function runVisualEditorCommand(
  crepe: Crepe,
  view: EditorView,
  detail: VisualEditorCommandDetail,
): boolean {
  try {
    let handled = false;
    switch (detail.command) {
      case "paragraph":
        handled =
          liftQuote(view, true) ||
          crepe.editor.action(callCommand(turnIntoTextCommand.key));
        break;
      case "heading1":
        handled = crepe.editor.action(callCommand(wrapInHeadingCommand.key, 1));
        break;
      case "heading2":
        handled = crepe.editor.action(callCommand(wrapInHeadingCommand.key, 2));
        break;
      case "heading3":
        handled = crepe.editor.action(callCommand(wrapInHeadingCommand.key, 3));
        break;
      case "heading4":
        handled = crepe.editor.action(callCommand(wrapInHeadingCommand.key, 4));
        break;
      case "heading5":
        handled = crepe.editor.action(callCommand(wrapInHeadingCommand.key, 5));
        break;
      case "heading6":
        handled = crepe.editor.action(callCommand(wrapInHeadingCommand.key, 6));
        break;
      case "blockquote":
        handled =
          liftQuote(view, false) ||
          crepe.editor.action(callCommand(wrapInBlockquoteCommand.key));
        break;
      case "bulletList":
        handled = crepe.editor.action(callCommand(wrapInBulletListCommand.key));
        break;
      case "orderedList":
        handled = crepe.editor.action(callCommand(wrapInOrderedListCommand.key));
        break;
      case "taskList":
        handled = markCurrentListItemAsTask(view);
        if (!handled) {
          handled = crepe.editor.action(callCommand(wrapInBulletListCommand.key));
          if (handled) markCurrentListItemAsTask(view);
        }
        break;
      case "codeBlock":
        handled = crepe.editor.action(callCommand(createCodeBlockCommand.key, ""));
        break;
      case "horizontalRule":
        handled = crepe.editor.action(callCommand(insertHrCommand.key));
        break;
      case "toggleBold":
        handled = crepe.editor.action(callCommand(toggleStrongCommand.key));
        break;
      case "toggleItalic":
        handled = crepe.editor.action(callCommand(toggleEmphasisCommand.key));
        break;
      case "toggleStrike":
        handled = crepe.editor.action(callCommand(toggleStrikethroughCommand.key));
        break;
      case "toggleInlineCode":
        handled = crepe.editor.action(callCommand(toggleInlineCodeCommand.key));
        break;
      case "clearFormatting":
        handled = clearCurrentFormatting(crepe, view);
        break;
      case "insertTable":
        if (selectionIsInTable(view)) break;
        handled = crepe.editor.action(
          callCommand(insertTableCommand.key, {
            row: clampedTableDimension(detail.rows, TABLE_MIN_ROWS, TABLE_MAX_ROWS, 3),
            col: clampedTableDimension(
              detail.columns,
              TABLE_MIN_COLUMNS,
              TABLE_MAX_COLUMNS,
              3,
            ),
          }),
        );
        break;
      case "addRowBefore":
        // A GFM table must keep its dedicated header row first. Milkdown's
        // generic add-before command creates a normal row even when the
        // selection is in that header, which violates the schema and can
        // split one table into two during normalization. In that one case,
        // insert the new data row immediately after the header instead.
        handled = crepe.editor.action(
          callCommand(
            selectionIsInTableHeaderRow(view)
              ? addRowAfterCommand.key
              : addRowBeforeCommand.key,
          ),
        );
        break;
      case "addRowAfter":
        handled = crepe.editor.action(callCommand(addRowAfterCommand.key));
        break;
      case "deleteRow":
        handled = deleteSelectedGfmTableRow(view);
        break;
      case "addColumnBefore":
        handled = crepe.editor.action(callCommand(addColBeforeCommand.key));
        break;
      case "addColumnAfter":
        handled = crepe.editor.action(callCommand(addColAfterCommand.key));
        break;
      case "deleteColumn":
        handled = deleteTableColumn(view.state, view.dispatch);
        break;
      case "alignTableLeft":
        handled = alignSelectedTableColumn(view, "left");
        break;
      case "alignTableCenter":
        handled = alignSelectedTableColumn(view, "center");
        break;
      case "alignTableRight":
        handled = alignSelectedTableColumn(view, "right");
        break;
      case "resizeTable":
        handled = resizeSelectedTable(view, detail.rows, detail.columns);
        break;
      case "deleteTable":
        handled = deleteWholeTable(view.state, view.dispatch);
        break;
    }
    if (handled) view.focus();
    return handled;
  } catch {
    return false;
  }
}

function revealInEditor(
  editorRoot: HTMLElement,
  scroller: HTMLElement,
  view: EditorView,
  reveal: VisualEditorRevealRequest,
  autofocus: boolean,
): boolean {
  const shouldFocus = reveal.focus === undefined || (reveal.focus && autofocus);
  let target: HTMLElement | null = null;
  let imagePosition: number | undefined;
  // An illustration on its own line has no searchable text. An explicit
  // image jump should use its node, not the nearest matching heading.
  if (reveal.imageSource) {
    view.state.doc.descendants((node, pos) => {
      if (imagePosition !== undefined) return false;
      if (node.type.name === "image" && node.attrs.src === reveal.imageSource) {
        const dom = view.nodeDOM(pos);
        if (dom instanceof HTMLElement) {
          target = dom;
          imagePosition = pos;
        }
      }
      return !node.isLeaf;
    });
  }
  const headings = Array.from(
    editorRoot.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6"),
  );
  if (reveal.headingIndex !== undefined) {
    const doc = editorRoot.matches(".ProseMirror")
      ? editorRoot
      : editorRoot.querySelector(".ProseMirror");
    const candidate = headings.filter((h) => h.parentElement === doc)[reveal.headingIndex];
    // Extra headings such as Setext titles can exist outside the ATX outline.
    if (
      candidate &&
      markdownHeadingSlug(candidate.textContent ?? "") ===
        markdownHeadingSlug(reveal.headingText ?? "")
    )
      target = candidate;
  }
  if (reveal.highlightFrom !== undefined) {
    target = editorRoot.querySelector<HTMLElement>(
      '[data-reading-start="' + reveal.highlightFrom + '"]',
    );
    reveal.onHighlightResolved?.(!!target);
    if (!target) return true;
  }
  const requestedSlug = anchorSlug(reveal.anchor);
  const requestedHeading = reveal.headingText
    ? normalizeHeadingText(reveal.headingText)
    : "";

  if (requestedSlug && !target) {
    const duplicates = new Map<string, number>();
    for (const heading of headings) {
      const base = markdownHeadingSlug(heading.textContent ?? "");
      const duplicate = duplicates.get(base) ?? 0;
      duplicates.set(base, duplicate + 1);
      const slug = duplicate === 0 ? base : `${base}-${duplicate}`;
      if (slug === requestedSlug) {
        target = heading;
        break;
      }
    }
  }

  if (requestedHeading) {
    target ??=
      headings.find(
        (heading) => normalizeHeadingText(heading.textContent ?? "") === requestedHeading,
      ) ?? null;
  }

  if (target) {
    try {
      const position = imagePosition ?? view.posAtDOM(target, 0);
      view.dispatch(view.state.tr.setSelection(selectionFor(view, position)));
    } catch {
      // The heading may have been replaced between the query and the selection.
    }
    if (reveal.scrollTop !== undefined) {
      scroller.scrollTop = reveal.scrollTop;
    } else {
      const scrollerBounds = scroller.getBoundingClientRect();
      const targetBounds = target.getBoundingClientRect();
      scroller.scrollTop = Math.max(
        0,
        scroller.scrollTop + targetBounds.top - scrollerBounds.top - 36,
      );
    }
    if (shouldFocus) view.focus();
    return true;
  }

  const position = reveal.semanticPosition
    ? visualPositionFromSemantic(view.state.doc, reveal.semanticPosition)
    : reveal.position;
  if (position === undefined) return false;
  const selection = selectionFor(view, position);
  view.dispatch(view.state.tr.setSelection(selection));
  if (shouldFocus) view.focus();
  if (reveal.scrollTop !== undefined) {
    scroller.scrollTop = reveal.scrollTop;
    return true;
  }
  try {
    const coordinates = view.coordsAtPos(selection.from);
    const scrollerBounds = scroller.getBoundingClientRect();
    scroller.scrollTop = Math.max(
      0,
      scroller.scrollTop + coordinates.top - scrollerBounds.top - 36,
    );
  } catch {
    // A numeric Markdown offset is only a compatibility fallback.
  }
  return true;
}

// A single broad replacement across several links would erase history for
// edits in between. Mark and attribute steps keep all text positions stable.
function applyReferenceChanges(view: EditorView, parsed: ProseMirrorNode): boolean {
  const current = withoutEditorTrailingParagraph(view.state.doc);
  const next = withoutEditorTrailingParagraph(parsed);
  if (current.content.size !== next.content.size) return false;
  const tr = view.state.tr;
  let compatible = true;
  current.descendants((node, pos) => {
    if (!compatible) return false;
    const other = next.nodeAt(pos);
    if (
      !other ||
      node.type !== other.type ||
      node.nodeSize !== other.nodeSize ||
      node.text !== other.text
    ) {
      compatible = false;
      return false;
    }
    const prevLink = node.marks.find((mark) => mark.type.name === "link");
    const nextLink = other.marks.find((mark) => mark.type.name === "link");
    if (prevLink && nextLink && !prevLink.eq(nextLink)) {
      tr.removeMark(pos, pos + node.nodeSize, prevLink);
      tr.addMark(pos, pos + node.nodeSize, nextLink);
    }
    if (node.type.name === "image" && node.attrs.src !== other.attrs.src) {
      tr.setNodeAttribute(pos, "src", other.attrs.src);
    }
    // Generated heading IDs and editor column widths are local view details.
    if (node.isInline && !tr.doc.nodeAt(pos)?.sameMarkup(other)) compatible = false;
    if (
      !node.isInline &&
      node.type.name !== "heading" &&
      node.type.name !== "table_cell" &&
      node.type.name !== "table_header" &&
      !node.sameMarkup(other)
    )
      compatible = false;
  });
  if (!compatible || !tr.docChanged) return false;
  view.dispatch(tr.setMeta("addToHistory", false));
  return true;
}

function applySharedVisualText(
  crepe: Crepe,
  view: EditorView,
  previous: string,
  value: string,
  linksOnly: boolean,
  beforeParse: (input: string) => void,
): void {
  if (previous === value) return;
  const edit =
    !linksOnly && previous.length >= LONG_DOCUMENT_LENGTH
      ? sourceParagraphChange(
          view.state.doc,
          normalizedSource(previous),
          normalizedSource(value),
          crepe.editor.action((ctx) => ctx.get(parserCtx)),
        )
      : undefined;
  if (edit?.insert !== undefined) {
    view.dispatch(
      view.state.tr
        .insertText(edit.insert, edit.from, edit.to)
        .setMeta("addToHistory", false),
    );
    return;
  }
  if (edit?.marks) {
    const { position, marks } = edit;
    const tr = view.state.tr.removeMark(position, position + marks.content.size);
    marks.forEach((child, offset) => {
      const start = position + offset;
      for (const mark of child.marks) tr.addMark(start, start + child.nodeSize, mark);
    });
    view.dispatch(tr.setMeta("addToHistory", false));
    return;
  }
  const nextDocument =
    edit?.document ??
    crepe.editor.action((ctx) => {
      const input = normalizeMathDelimiters(value);
      beforeParse(input);
      const parsed = ctx.get(parserCtx)(input);
      // Match the mounted long-document heading IDs before diffing. Otherwise
      // two identical headings bracket a spurious whole-document replacement.
      return value.length >= LONG_DOCUMENT_LENGTH
        ? prepareLongDocument(parsed, ctx.get(headingIdGenerator.key))
        : parsed;
    });
  if (linksOnly && applyReferenceChanges(view, nextDocument)) return;
  const from = view.state.doc.content.findDiffStart(nextDocument.content);
  if (from === null) return;
  const end = view.state.doc.content.findDiffEnd(nextDocument.content);
  if (!end) return;
  // Repeated text can make the common prefix/suffix overlap. This is the
  // standard ProseMirror fragment-diff adjustment before slicing a document.
  const overlap = from - Math.min(end.a, end.b);
  const to = overlap > 0 ? end.a + overlap : end.a;
  const nextTo = overlap > 0 ? end.b + overlap : end.b;
  view.dispatch(
    view.state.tr
      .replace(from, to, nextDocument.slice(from, nextTo))
      .setMeta("addToHistory", false),
  );
}

let codeStylesReady = false;

// WebKit retains backing tiles for distant scroll positions. A viewport-sized
// foreignObject keeps painting local while the HTML scroller still handles
// wheel, selection, IME and scrollbar dragging. No viewBox or scaling.
function VisualViewport({ length, children }: { length: number; children: ReactNode }) {
  // Decide once per editor. Reparenting a live ProseMirror loses its selection.
  const [bounded] = useState(() => usesBoundedViewport(length));
  if (!bounded) return children;
  return (
    <svg className="visual-markdown-viewport" role="presentation">
      <foreignObject width="100%" height="100%">
        {children}
      </foreignObject>
    </svg>
  );
}

function VisualMarkdownEditorInstance({
  onReadingAction,
  onHighlightSelection,
  highlights,
  visualDocumentCache,
  historySlot,
  linkCatalog,
  linkEdits,
  documentId,
  imageBase = documentId,
  value,
  autofocus = true,
  readOnly = false,
  codeWrap = false,
  initialView,
  surfaceActivation,
  locale = "zh-CN",
  findRequest,
  onFindRequestConsumed,
  reveal,
  showCodeLineNumbers = true,
  showTypingHints = true,
  onChange,
  onImagePaste,
  imageInsertRequest,
  onImageInsertConsumed,
  onInternalLink,
  onPasteRejected,
  onPasteError,
  onOpenVisual,
  onRevealConsumed,
  onViewChange,
}: VisualMarkdownEditorProps) {
  const installLinks = useLinkSuggestions(linkCatalog, documentId, locale, readOnly);
  const shortcuts = useFormattingShortcuts();
  const shortcutsRef = useRef(shortcuts);
  const toolbarLocaleRef = useRef(locale);
  useLayoutEffect(() => {
    shortcutsRef.current = shortcuts;
    toolbarLocaleRef.current = locale;
    const toolbar = editorViewRef.current && selectionToolbar(editorViewRef.current);
    if (toolbar) labelSelectionToolbar(toolbar, locale, shortcuts);
  }, [locale, shortcuts]);
  const messages = EDITOR_MESSAGES[locale];
  const scrollerRef = useRef<HTMLDivElement>(null);
  const editorRootRef = useRef<HTMLDivElement>(null);
  const crepeRef = useRef<Crepe | null>(null);
  const editorViewRef = useRef<EditorView | null>(null);
  const onHighlightSelectionRef = useRef(onHighlightSelection);
  const highlightsRef = useRef(highlights);
  useLayoutEffect(() => {
    highlightsRef.current = highlights;
    if (editorViewRef.current)
      paintHighlights(editorViewRef.current, highlights, editorValueRef.current);
  }, [highlights]);
  const readyRef = useRef(false);
  const readOnlyRef = useRef(readOnly);
  // Reading mode also switches hints off. Keep this preference out of the
  // instance key so the document, Undo and lazy block measurements survive.
  const diagramStyle = use(AppSettingsContext)?.settings.diagramStyle ?? "engineering";
  const diagramController = useRef<ReturnType<
    typeof createMermaidPreviewController
  > | null>(null);
  const diagramStyleRef = useRef(diagramStyle);
  useLayoutEffect(() => {
    diagramStyleRef.current = diagramStyle;
    diagramController.current?.setStyle(diagramStyle);
  }, [diagramStyle]);
  const typingHintsEnabled = useRef(showTypingHints);
  const syncReadOnlyRef = useRef<() => void>(() => {});
  const initialViewRestoredRef = useRef(false);
  const metadata = frontMatter(value);
  const editorValueRef = useRef(value);
  const linkEditsRef = useRef(linkEdits);
  useLayoutEffect(() => {
    linkEditsRef.current = linkEdits;
  }, [linkEdits]);
  const syncValueRef = useRef<(nextValue: string) => void>(() => {});
  const resumeBackgroundWorkRef = useRef<() => void>(() => {});
  const resetCompositionRef = useRef<() => void>(() => {});
  const serializedValueRef = useRef<string | null>(null);
  const latestValueRef = useRef(value);
  const latestAutofocusRef = useRef(autofocus);
  const latestRevealRef = useRef(reveal);
  const onChangeRef = useRef(onChange);
  const onImagePasteRef = useRef(onImagePaste);
  const imageInsertRequestRef = useRef(imageInsertRequest);
  const onImageInsertConsumedRef = useRef(onImageInsertConsumed);
  const consumedImageInsertRef = useRef<number | null>(null);
  const applyImageInsertRequestRef = useRef<() => void>(() => {});
  const onInternalLinkRef = useRef(onInternalLink);
  const onPasteRejectedRef = useRef(onPasteRejected);
  const onPasteErrorRef = useRef(onPasteError);
  const onOpenVisualRef = useRef(onOpenVisual);
  const onRevealConsumedRef = useRef(onRevealConsumed);
  const onViewChangeRef = useRef(onViewChange);
  const consumedRevealRef = useRef<number | null>(null);
  const dismissedFencePrefixRef = useRef<string | null>(null);
  const typingCompletionRef = useRef<CodeFenceTypingCompletion | null>(null);
  // While a move is rewriting relative links, the old text still uses the old base.
  const locationRef = useRef({
    path: documentId,
    imageBase,
    images: new Set<() => void>(),
  });
  useLayoutEffect(() => {
    locationRef.current.path = documentId;
    locationRef.current.imageBase = imageBase;
  }, [documentId, imageBase]);
  const [openingLongDocument] = useState(() => value.length >= LONG_DOCUMENT_LENGTH);
  const initialConfigRef = useRef({
    historySlot,
    visualDocumentCache,
    codeWrap,
    initialView,
    locale,
    messages,
    showCodeLineNumbers,
    value,
  });
  const [creationError, setCreationError] = useState<string | null>(null);
  const [editingImage, setEditingImage] = useState<ImageEditTarget | null>(null);
  const closeImageEditor = useCallback(() => setEditingImage(null), []);
  const [typingCompletion, setTypingCompletion] =
    useState<CodeFenceTypingCompletion | null>(null);
  const [previewTable, setPreviewTable] = useState<ProseMirrorNode | null>(null);
  const [tableSelection, setTableSelection] = useState<SelectedTableSnapshot | null>(null);
  const [pendingGrid, setPendingGrid] = useState<
    (GridPaste & { blocked: () => boolean }) | null
  >(null);
  const gridDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (pendingGrid) gridDialog.current?.showModal?.();
  }, [pendingGrid]);
  function finishGridPaste(accept: boolean) {
    const view = editorViewRef.current;
    gridDialog.current?.close?.();
    setPendingGrid(null);
    if (!pendingGrid || !view || !isActiveEditorSurface(view.dom) || readOnlyRef.current)
      return;
    if (accept) {
      if (
        pendingGrid.blocked() ||
        view.composing ||
        !view.editable ||
        view.state.doc !== pendingGrid.state.doc ||
        !view.state.selection.eq(pendingGrid.state.selection)
      ) {
        onPasteRejectedRef.current?.(
          locale === "zh-CN"
            ? "粘贴位置已改变，请重新粘贴。"
            : "The target changed. Paste again.",
        );
        return;
      }
      view.dispatch(pendingGrid.transaction);
      view.dispatch(closeHistory(view.state.tr).setMeta("addToHistory", false));
    }
    view.focus();
  }
  const tableRailRef = useRef<HTMLDivElement>(null);
  const tableToolsRef = useRef<HTMLDivElement>(null);
  const [tablePanel, setTablePanel] = useState<"insert" | "tools" | "resize" | null>(null);
  const [tableGridHover, setTableGridHover] = useState({ rows: 3, columns: 3 });
  const [tableResizeDraft, setTableResizeDraft] = useState({ rows: 3, columns: 3 });
  const [previousReadOnly, setPreviousReadOnly] = useState(readOnly);
  if (previousReadOnly !== readOnly) {
    setPreviousReadOnly(readOnly);
    if (readOnly) {
      setTypingCompletion(null);
      setTablePanel(null);
      setEditingImage(null);
      setPendingGrid(null);
    }
  }
  const find = usePageFind(findRequest, onFindRequestConsumed);
  const { targetRef: findTargetRef, refresh: refreshFind } = find;

  const setCompletion = useCallback(
    (
      update:
        | CodeFenceTypingCompletion
        | null
        | ((current: CodeFenceTypingCompletion | null) => CodeFenceTypingCompletion | null),
    ) => {
      setTypingCompletion((current) => {
        const next = typeof update === "function" ? update(current) : update;
        typingCompletionRef.current = next;
        return next;
      });
    },
    [],
  );

  const acceptFenceLanguage = useCallback(
    (language: string) => {
      const view = editorViewRef.current;
      if (readOnlyRef.current || !view || !createCodeBlockFromFenceQuery(view, language))
        return;
      dismissedFencePrefixRef.current = null;
      setCompletion(null);
    },
    [setCompletion],
  );

  const runCommand = useCallback((detail: VisualEditorCommandDetail) => {
    const crepe = crepeRef.current;
    const view = editorViewRef.current;
    if (readOnlyRef.current || !crepe || !view || !readyRef.current) return false;
    if (
      detail.command === "insertTable" &&
      detail.rows === undefined &&
      detail.columns === undefined
    ) {
      if (selectionIsInTable(view)) return false;
      setTableGridHover({ rows: 3, columns: 3 });
      setTablePanel("insert");
      return true;
    }
    const handled = runVisualEditorCommand(crepe, view, detail);
    if (!handled) return false;
    setTableSelection(selectedTableSnapshot(view));
    if (detail.command === "insertTable" || detail.command === "resizeTable")
      setTablePanel(null);
    return true;
  }, []);

  useLayoutEffect(() => {
    readOnlyRef.current = readOnly;
    typingHintsEnabled.current = showTypingHints;
    if (!showTypingHints) setCompletion(null);
    syncReadOnlyRef.current();
    refreshFind();
  }, [readOnly, refreshFind, setCompletion, showTypingHints]);

  const tablePosition = tableSelection?.tablePosition;
  useLayoutEffect(() => {
    const anchor = tableToolsRef.current;
    const scroller = scrollerRef.current;
    if (readOnly || !anchor || !scroller) return;
    const table =
      tablePosition === undefined ? null : editorViewRef.current?.nodeDOM(tablePosition);
    if (tablePosition !== undefined && !(table instanceof Element)) return;
    return trackTableTools(
      anchor,
      tableRailRef.current,
      scroller,
      table instanceof Element ? table : null,
      editorRootRef.current,
      () => {
        const view = editorViewRef.current;
        if (!view || view.isDestroyed) return null;
        const { node } = view.domAtPos(view.state.selection.head);
        return (
          (node instanceof Element ? node : node.parentElement)
            ?.closest("td,th")
            ?.getBoundingClientRect() ?? null
        );
      },
    );
  }, [readOnly, tablePosition, tablePanel]);

  useEffect(() => {
    if (!tablePanel) return;
    const close = () => setTablePanel(null);
    const outside = (event: Event) => {
      if (
        event.target instanceof Node &&
        !tableToolsRef.current?.contains(event.target) &&
        !tableRailRef.current?.contains(event.target)
      )
        close();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      if (event.key === "Escape") {
        if (
          tableToolsRef.current?.contains(document.activeElement) ||
          tableRailRef.current?.contains(document.activeElement)
        )
          editorViewRef.current?.focus();
        close();
      } else if (
        event.target instanceof Node &&
        scrollerRef.current?.contains(event.target) &&
        !tableRailRef.current?.contains(event.target)
      )
        close();
    };
    const scroller = scrollerRef.current;
    scroller?.addEventListener("scroll", close);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside);
    window.addEventListener("keydown", onKey);
    return () => {
      scroller?.removeEventListener("scroll", close);
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside);
      window.removeEventListener("keydown", onKey);
    };
  }, [tablePanel]);

  useLayoutEffect(() => {
    latestAutofocusRef.current = autofocus;
    latestValueRef.current = value;
    latestRevealRef.current = reveal;
    imageInsertRequestRef.current = imageInsertRequest;
    onImageInsertConsumedRef.current = onImageInsertConsumed;
  }, [autofocus, imageInsertRequest, onImageInsertConsumed, reveal, value]);

  useLayoutEffect(() => {
    onChangeRef.current = onChange;
    onHighlightSelectionRef.current = onHighlightSelection;
    onImagePasteRef.current = onImagePaste;
    onInternalLinkRef.current = onInternalLink;
    onPasteRejectedRef.current = onPasteRejected;
    onPasteErrorRef.current = onPasteError;
    onOpenVisualRef.current = onOpenVisual;
    onRevealConsumedRef.current = onRevealConsumed;
    onViewChangeRef.current = onViewChange;
  }, [
    onChange,
    onHighlightSelection,
    onImagePaste,
    onInternalLink,
    onOpenVisual,
    onPasteError,
    onPasteRejected,
    onRevealConsumed,
    onViewChange,
  ]);

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    const editorRoot = editorRootRef.current;
    if (!scroller || !editorRoot) return;

    initialViewRestoredRef.current = false;
    const initial = initialConfigRef.current;
    const documentLocation = locationRef.current;
    let cancelled = false;
    let cancelScheduled: (() => void) | undefined;
    let interactedBeforeRestore = false;
    let scrolledBeforeRestore = false;
    let supersededReveal: number | undefined;
    const noteEarlyInteraction = () => {
      if (!initialViewRestoredRef.current && readyRef.current) {
        interactedBeforeRestore = true;
        supersededReveal = latestRevealRef.current?.requestId;
      }
    };
    let compositionFrame = 0;
    let composing = false;
    // Milkdown sometimes dispatches an untagged transaction for an HTML slice.
    function pasteHtml(view: EditorView, html: string, event: ClipboardEvent) {
      view.dispatch(closeHistory(view.state.tr).setMeta("addToHistory", false));
      try {
        return view.pasteHTML(html, event);
      } finally {
        // Wait for all appended steps (e.g. a trailing paragraph) to join the paste.
        view.dispatch(closeHistory(view.state.tr).setMeta("addToHistory", false));
      }
    }
    let needsCaret = false;
    let readingClick: number | undefined;
    let finishingComposition = false;
    let forwardingCodeComposition = false;
    let pendingExternalValue: { base: string; value: string } | null = null;
    const codeReadOnly = new Compartment();
    const codeReadOnlyExtensions = () =>
      Prec.highest([
        CodeMirrorState.readOnly.of(readOnlyRef.current),
        CodeMirrorView.editable.of(!readOnlyRef.current),
        // Noneditable code still needs focus for mouse selection and clipboard
        // commands; otherwise CM cannot retain its range inside the parent PM.
        CodeMirrorView.contentAttributes.of({ tabindex: "0" }),
      ]);
    const syncCodeReadOnly = (scope: HTMLElement = editorRoot) => {
      for (const element of scope.querySelectorAll<HTMLElement>(".cm-editor")) {
        const code = CodeMirrorView.findFromDOM(element);
        if (
          code &&
          codeReadOnly.get(code.state) &&
          (code.state.readOnly !== readOnlyRef.current ||
            code.state.facet(CodeMirrorView.editable) === readOnlyRef.current)
        ) {
          code.dispatch({ effects: codeReadOnly.reconfigure(codeReadOnlyExtensions()) });
        }
      }
    };
    const longDocument = initial.value.length >= LONG_DOCUMENT_LENGTH;
    const opening = scroller
      .closest(".visual-markdown-editor-frame")
      ?.querySelector<HTMLElement>(".visual-opening");
    const finishOpening = () => {
      if (opening) opening.hidden = true;
      scroller.removeAttribute("aria-busy");
    };
    if (longDocument && opening) {
      scroller.setAttribute("aria-busy", "true");
      opening.hidden = false;
    }
    const imageViewport = createImageViewport(scroller);
    // Limit WebKit's first-input spelling cost on very large notes. Decide once
    // at mount so typing cannot change the attributes of an active IME host.
    const largeWebKitDocument =
      initial.value.length >= 200_000 && usesBoundedViewport(initial.value.length);
    const mermaidPreview = createMermaidPreviewController(
      editorRoot,
      () => cancelled,
      longDocument
        ? (source) => renderMermaidSvg(source, { isolateFlowchart: true })
        : undefined,
      {
        renderFailed: initial.messages.mermaidRenderFailed,
        rendering: initial.messages.mermaidRendering,
      },
      scroller,
      longDocument,
    );

    diagramController.current = mermaidPreview;
    mermaidPreview.setStyle(diagramStyleRef.current);
    const updateTypingCompletion = (view: EditorView) => {
      if (cancelled || readOnlyRef.current || !typingHintsEnabled.current) return;
      const nextCompletion = codeFenceTypingCompletion(view, scroller);
      if (nextCompletion && dismissedFencePrefixRef.current === nextCompletion.prefix) {
        setCompletion(null);
        return;
      }
      if (
        dismissedFencePrefixRef.current !== null &&
        dismissedFencePrefixRef.current !== nextCompletion?.prefix
      ) {
        dismissedFencePrefixRef.current = null;
      }
      setCompletion((current) => {
        if (!nextCompletion) return null;
        const selectedIndex =
          current?.prefix === nextCompletion.prefix
            ? Math.min(current.selectedIndex, nextCompletion.suggestions.length - 1)
            : 0;
        if (
          current?.prefix === nextCompletion.prefix &&
          current.selectedIndex === selectedIndex &&
          current.left === nextCompletion.left &&
          current.top === nextCompletion.top &&
          current.suggestions.map(({ id }) => id).join("\0") ===
            nextCompletion.suggestions.map(({ id }) => id).join("\0")
        ) {
          return current;
        }
        return { ...nextCompletion, selectedIndex };
      });
    };

    const updateTableSelection = (view: EditorView) => {
      if (cancelled || readOnlyRef.current) return;
      const selection = selectedTableSnapshot(view);
      setTableSelection((previous) =>
        previous?.tablePosition === selection?.tablePosition &&
        previous?.columns === selection?.columns &&
        previous?.rows === selection?.rows &&
        previous?.alignment === selection?.alignment
          ? previous
          : selection,
      );
      setTablePanel((panel) => {
        if (!panel) return null;
        if (panel === "insert") return selection ? null : panel;
        return selection ? panel : null;
      });
    };

    const localizeCodeControls = (scope: HTMLElement = editorRoot) => {
      const buttons = scope.querySelectorAll<HTMLButtonElement>(
        ".milkdown-code-block .language-button",
      );
      for (const button of buttons) {
        const textNode = Array.from(button.childNodes).find(
          (node) => node.nodeType === Node.TEXT_NODE,
        );
        const label = textNode?.textContent?.trim();
        syncDiagramTools(
          button,
          label ?? "",
          readOnlyRef.current,
          initial.messages.mermaidOpen,
        );
        if (!textNode || !label) continue;
        // Crepe's preview text callback has no language argument. Resolve
        // the label in the mounted toolbar, including after a language change.
        const toggle = button
          .closest(".tools")
          ?.querySelector<HTMLElement>("[data-preview-action]");
        if (toggle) {
          const edit = toggle.dataset.previewAction === "edit";
          const messages = initial.messages;
          const text =
            label.toLowerCase() === "latex"
              ? edit
                ? messages.codeEditFormulaSource
                : messages.codeHideFormulaSource
              : edit
                ? messages.codeEditPreviewSource
                : messages.codeHidePreviewSource;
          if (toggle.textContent !== text) toggle.textContent = text;
          const editButton = toggle.closest("button");
          if (editButton && editButton.title !== text) editButton.title = text;
        }
        if (label === "Text") {
          textNode.textContent = initial.messages.codePlainText;
          button.dataset.emptyLanguage = "true";
        } else if (
          button.dataset.emptyLanguage === "true" &&
          label !== initial.messages.codePlainText
        ) {
          delete button.dataset.emptyLanguage;
        }
      }
    };
    const codeControlObserver = new MutationObserver((records) => {
      // CodeMirror writes a lot of DOM as it measures lines. Only visit
      // newly mounted editors and changed language labels, never all fences.
      const controls = new Set<HTMLElement>();
      let mounted = false;
      for (const record of records) {
        const target =
          record.target instanceof Element ? record.target : record.target.parentElement;
        // These descendants cannot mount a fence or its language button.
        if (
          target?.closest('.cm-editor, [data-type="math_inline"], .visual-mermaid-preview')
        )
          continue;
        const tools = target?.closest<HTMLElement>(".tools");
        if (tools) controls.add(tools);
        for (const node of record.addedNodes) {
          if (!(node instanceof HTMLElement)) continue;
          if (node.matches(".language-button") || node.querySelector(".language-button")) {
            controls.add(node.parentElement ?? node);
          }
          if (node.matches(".cm-editor") || node.querySelector(".cm-editor")) {
            syncCodeReadOnly(node.parentElement ?? node);
            mounted = true;
          }
        }
      }
      for (const scope of controls) localizeCodeControls(scope);
      if (mounted) refreshFind();
    });

    const disposeLinkField = installWrappingLinkEditor(
      editorRoot,
      initial.locale === "zh-CN" ? "链接地址" : "Link address",
    );

    const reportView = (view: EditorView, preferViewport = false) => {
      if (cancelled || !initialViewRestoredRef.current || !isActiveEditorSurface(scroller))
        return;
      // Record the position in the event's turn. Deferring it to an animation
      // frame loses the last scroll/selection when a mode switch unmounts us.
      onViewChangeRef.current?.(
        visualSnapshot(view, scroller, preferViewport, longDocument),
      );
    };

    let restoredSizes: number | undefined;
    const toolbarCommands = new Map<string, () => void>();
    const crepe = new Crepe({
      root: editorRoot,
      features: {
        [CrepeFeature.AI]: false,
        [CrepeFeature.BlockEdit]: false,
        [CrepeFeature.ImageBlock]: false,
        [CrepeFeature.Placeholder]: false,
        [CrepeFeature.Table]: false,
        [CrepeFeature.TopBar]: false,
      },
      featureConfigs: {
        [CrepeFeature.Toolbar]: {
          buildToolbar: (builder) => {
            builder.getGroup("function").addItem("bookmark-selection", {
              icon: '<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" d="M5 4.5A1.5 1.5 0 0 1 6.5 3h11A1.5 1.5 0 0 1 19 4.5V21l-7-4.5L5 21Z"/></svg>',
              // Resolve the selection on demand only, never on caret moves.
              active: () => false,
              onRun: (ctx) => {
                const view = ctx.get(editorViewCtx);
                if (
                  view.editable &&
                  !view.composing &&
                  onHighlightSelectionRef.current?.(view.dom)
                ) {
                  const toolbar = selectionToolbar(view);
                  if (toolbar) {
                    const { from, to } = view.state.selection;
                    toolbar.dataset.dismissed = `${from}:${to}`;
                  }
                }
              },
            });
            for (const { items } of builder.build()) {
              for (const { key, onRun } of items) {
                if (onRun) toolbarCommands.set(key, () => crepe.editor.action(onRun));
              }
            }
          },
        },
        [CrepeFeature.Cursor]: {
          // IME selections repeatedly add/remove the virtual cursor at doc start.
          // That changes :first-child margins and triggers scroll restoration.
          virtual: false,
        },
        [CrepeFeature.CodeMirror]: {
          copyText: initial.messages.codeCopy,
          extensions: [
            codeReadOnly.of(codeReadOnlyExtensions()),
            codeFindDecorations,
            CodeMirrorView.updateListener.of((update) => {
              if (
                !finishingComposition ||
                !update.docChanged ||
                !update.transactions.some((transaction) =>
                  transaction.isUserEvent("input.type.compose"),
                )
              )
                return;
              // The stock node forwards this update to PM immediately after
              // our listener, but does not copy CM's composition annotation.
              forwardingCodeComposition = true;
              queueMicrotask(() => {
                forwardingCodeComposition = false;
              });
            }),
            CodeMirrorState.transactionFilter.of((transaction) => {
              if (
                readyRef.current &&
                transaction.docChanged &&
                scroller.closest("[data-parked-visual]")
              )
                return [];
              if (readyRef.current || !transaction.docChanged) return transaction;
              // Crepe's code-node synchronization requests scrollIntoView even
              // for passive updates. Keep the embedded code surface stationary
              // while its enclosing document applies a shared-text transaction.
              return {
                changes: transaction.changes,
                selection: transaction.newSelection,
                effects: transaction.effects,
                annotations: CodeMirrorTransaction.addToHistory.of(false),
                scrollIntoView: false,
              };
            }),
            ...(initial.codeWrap ? [CodeMirrorView.lineWrapping] : []),
            ...(initial.showCodeLineNumbers ? [] : [hideCodeBlockGutters]),
          ],
          noResultText: initial.messages.codeNoResult,
          previewLabel: initial.messages.codePreview,
          previewLoading: initial.messages.codePreviewLoading,
          previewOnlyByDefault: true,
          previewToggleText: (previewOnly) =>
            previewOnly
              ? `<span data-preview-action="edit">${initial.messages.codeEditPreviewSource}</span>`
              : `<span data-preview-action="hide">${initial.messages.codeHidePreviewSource}</span>`,
          renderPreview: mermaidPreview.renderPreview,
          searchPlaceholder: initial.messages.codeLanguageSearch,
          // Crepe fills missing config with oneDark via defaultsDeep. Wrapping
          // the themed extensions in a precedence value keeps that default
          // array from being merged back in at nested indexes.
          theme: Prec.highest(codeBlockTheme),
        },
      },
    });

    // Single stars are commonly multiplication operators in technical notes.
    // Remove their typing shortcut before creation; keep Markdown parsing,
    // explicit italic commands and the double-star bold rule.
    void crepe.editor.remove(emphasisStarInputRule);
    void crepe.editor.remove(insertImageInputRule);
    crepe.editor.use(inlineReferenceRule());
    // The stock listener serializes the full document at startup even when
    // nobody subscribes. Our synchronous transaction plugin owns the updates.
    void crepe.editor.remove(listener);
    // Crepe's default uploader creates temporary blob: URLs which break on reopen.
    void crepe.editor.remove(uploadPlugin);

    let header = frontMatter(initial.value);
    const body = initial.value.slice(header.length);
    const hasImages = body.includes("![");
    const markdownSerializer = new VisualMarkdownSerializer();
    let prepareTimer = 0;
    let prepared = false;
    const prepareLiterals = (event?: FocusEvent) => {
      const view = editorViewRef.current;
      if (
        !longDocument ||
        prepared ||
        !view ||
        (event && event.target !== view.dom) ||
        readOnlyRef.current ||
        document.hidden ||
        !isActiveEditorSurface(scroller) ||
        serializedValueRef.current !== null
      )
        return;
      const doc = view.state.doc;
      let parts: Generator<void> | undefined;
      const advance = () => {
        prepareTimer = 0;
        if (
          cancelled ||
          composing ||
          view.composing ||
          readOnlyRef.current ||
          document.hidden ||
          !isActiveEditorSurface(scroller) ||
          !readyRef.current ||
          view.state.doc !== doc ||
          serializedValueRef.current !== null
        )
          return;
        parts ??= markdownSerializer.prepare(doc);
        const until = performance.now() + 1;
        do {
          if (parts.next().done) {
            prepared = true;
            return;
          }
        } while (performance.now() < until);
        prepareTimer = window.setTimeout(advance, 16);
      };
      window.clearTimeout(prepareTimer);
      prepareTimer = window.setTimeout(advance, 160);
    };
    // Hidden timers may stop entirely. Resume the same immutable slices only
    // after the visible editor settles, never in the frame that restores it.
    const resumeBackgroundWork = () => {
      if (document.hidden || !isActiveEditorSurface(scroller)) {
        window.clearTimeout(prepareTimer);
        imageViewport.suspend();
        return;
      }
      mermaidPreview.onInteraction();
      imageViewport.resume();
      prepareLiterals();
    };
    if (longDocument || hasImages) {
      document.addEventListener("visibilitychange", resumeBackgroundWork);
      resumeBackgroundWorkRef.current = resumeBackgroundWork;
    }
    if (longDocument) {
      scroller.addEventListener("input", mermaidPreview.onInteraction, true);
      scroller.addEventListener("compositionstart", mermaidPreview.onInteraction, true);
    }
    const restored = readVisualHistory(initial.historySlot, initial.value);
    const spelling = new OriginalSpelling(restored?.original);
    let references: ReturnType<typeof referenceSpelling>;
    let captured: ReferenceIndex | undefined;
    let captureInput: string | undefined;
    let reusedHistory = Boolean(restored);
    let measuredSizes: MathSizes = restored?.sizes ?? [];
    const math = createInlineMathView(scroller, longDocument);
    math.prepare(body);
    crepe.editor.config(async (ctx) => {
      const snapshot =
        restored ??
        (await initial.visualDocumentCache?.get(documentLocation.path, initial.value));
      if (cancelled) return;
      restoredSizes = snapshot?.sizes.length;
      if (snapshot)
        math.restore(
          snapshot.sizes,
          "equations" in snapshot ? snapshot.equations : undefined,
        );
      if (restored)
        ctx.update(editorStateOptionsCtx, (previous) => (options) => {
          const state = previous(options);
          return { ...state, plugins: state.plugins?.map(restored.restore) };
        });
      const fromCache = !!snapshot;
      if (longDocument || hasImages) {
        ctx.update(editorStateOptionsCtx, (previous) => (options) => {
          const state = previous(options);
          if (!state.doc) return state;
          if (hasImages) imageViewport.prepare(state.doc, documentLocation.imageBase);
          if (!longDocument) return state;
          // WebKit restyles the entire note when the first lazy fence adds
          // CodeMirror's global stylesheet. Install the same styles before
          // mounting the long DOM. The empty view is never attached or focused.
          if (
            !codeStylesReady &&
            scroller.closest(".visual-markdown-viewport") &&
            state.doc.content.content.some((node) => node.type.name === "code_block")
          ) {
            const styles = new CodeMirrorView({
              root: scroller.ownerDocument,
              extensions: [drawSelection(), ...ctx.get(codeBlockConfig.key).extensions],
            });
            styles.destroy();
            codeStylesReady = true;
          }
          if (!fromCache) math.prime(state.doc);
          return {
            ...state,
            plugins: state.plugins?.map(longDocumentPlugin),
            doc: fromCache
              ? state.doc
              : prepareLongDocument(state.doc, ctx.get(headingIdGenerator.key)),
          };
        });
        if (longDocument && !snapshot) await math.beforeLayout();
      }
      if (cancelled) return;
      const input = snapshot ? undefined : normalizeMathDelimiters(body);
      captured = snapshot?.references;
      if (input?.includes("]:")) captureInput = input;
      // Retain the Markdown alert marker after edits. Scope this to quoted
      // paragraphs so literal code and normal bracket escaping stay intact.
      ctx.update(remarkStringifyOptionsCtx, (options) => {
        const text = options.handlers?.text;
        if (!text) return options;
        return {
          ...options,
          handlers: {
            ...options.handlers,
            text(node, parent, state, info) {
              const value = text(node, parent, state, info);
              if (
                node.type === "text" &&
                node.value.startsWith("[!") &&
                parent?.type === "paragraph" &&
                parent.children[0] === node &&
                (parent.children.length === 1 ||
                  node.value.includes("\n") ||
                  parent.children[1]?.type === "break" ||
                  (parent.children[1]?.type === "text" &&
                    parent.children[1].value.startsWith("\n"))) &&
                state.stack.includes("blockquote") &&
                calloutType(node.value) &&
                value.startsWith("\\[!")
              )
                return value.slice(1);
              return value;
            },
          },
        };
      });
      ctx.update(remarkPluginsCtx, (plugins) => [
        { plugin: boundedMarkdown, options: {} },
        {
          options: {},
          plugin: () => (tree, file) => {
            if (captureInput !== undefined && file.value === captureInput) {
              captured = indexReferences(captureInput, tree.children);
              captureInput = undefined;
            }
          },
        },
        ...plugins,
      ]);
      ctx.set(defaultValueCtx, snapshot?.parsed ?? input!);
    });
    crepe.editor.config((ctx) => {
      if (longDocument)
        ctx.update(codeBlockConfig.key, (config) => ({
          ...config,
          scheduleMount: mermaidPreview.scheduleMount,
        }));
      ctx.update(nodeViewCtx, (views) => views.concat([["math_inline", math.view]]));
      ctx.update(htmlSchema.key, (previous) => (context) => {
        const schema = previous(context);
        return {
          ...schema,
          toDOM(node) {
            if (node.attrs.value === "<BR>")
              return ["br", { "data-type": "html", "data-value": "<BR>" }];
            return schema.toDOM!(node);
          },
        };
      });
      // Markdown omits an image title as null. Milkdown's image schema requires
      // strings when hydrating a cached document after switching tabs.
      ctx.update(imageSchema.key, (previous) => (context) => {
        const schema = previous(context);
        return {
          ...schema,
          parseMarkdown: {
            ...schema.parseMarkdown,
            runner(state, node, type) {
              schema.parseMarkdown.runner(
                state,
                { ...node, title: node.title ?? "", alt: node.alt ?? "" },
                type,
              );
            },
          },
        };
      });
      // Live settings own formatting bindings. Keep other editing keys.
      ctx.update(headingKeymap.key, (current) => ({
        ...current,
        TurnIntoH1: { shortcuts: [] },
        TurnIntoH2: { shortcuts: [] },
        TurnIntoH3: { shortcuts: [] },
        TurnIntoH4: { shortcuts: [] },
        TurnIntoH5: { shortcuts: [] },
        TurnIntoH6: { shortcuts: [] },
      }));
      ctx.set(paragraphKeymap.key, { TurnIntoText: { shortcuts: [] } });
      ctx.set(strongKeymap.key, { ToggleBold: { shortcuts: [] } });
      ctx.set(emphasisKeymap.key, { ToggleEmphasis: { shortcuts: [] } });
      ctx.set(inlineCodeKeymap.key, { ToggleInlineCode: { shortcuts: [] } });
      ctx.set(strikethroughKeymap.key, { ToggleStrikethrough: { shortcuts: [] } });
      ctx.set(blockquoteKeymap.key, { WrapInBlockquote: { shortcuts: [] } });
      ctx.set(codeBlockKeymap.key, { CreateCodeBlock: { shortcuts: [] } });
    });

    // Keep lazy code/diagram blocks at their measured height while off screen.
    crepe.editor.use(stableCodeBlockView);

    // Crepe's ImageBlock changes CommonMark image alt text into its caption
    // model. Keep the standard image node so Markdown round-trips losslessly,
    // and only customize its DOM URL and viewer affordance.
    crepe.editor.use(
      visualImageView(
        documentLocation,
        imageViewport,
        initial.messages,
        () => cancelled,
        setEditingImage,
      ),
    );
    // The stock table NodeView squeezes wide tables into the prose width and
    // cannot expose ProseMirror's column-resize handles. Keep the GFM schema
    // and serializer, but use the official resizable TableView. Its `colwidth`
    // attrs are deliberately ignored by the Markdown serializer, so widths are
    // view state and never alter the saved file.
    crepe.editor.use(workspaceTableColumnResizing);
    crepe.editor.use($prose(tableStatusView));
    crepe.editor.use($prose(() => visualFindPlugin()));
    crepe.editor.use($prose(() => readingHighlights()));
    crepe.editor.use($prose(readingLayout));

    // Listener.markdownUpdated is debounced by Milkdown. Keeping this plugin
    // synchronous guarantees that an immediate Cmd+S sees the latest Markdown.
    crepe.editor.use(
      $prose(
        (ctx) =>
          new Plugin({
            props: {
              attributes: ({ selection }) => ({
                ...(selection instanceof GapCursor ? { "data-gap-cursor": "true" } : {}),
                tabindex: "0",
                autocapitalize: "off",
                autocorrect: "off",
                ...(largeWebKitDocument ? { spellcheck: "false" } : {}),
                // React can retain the native range here. ProseMirror owns
                // this subtree, including the marked text during composition.
                ...(longDocument ? { "data-notespace-selection": "dom" } : {}),
                "aria-readonly": String(readOnlyRef.current),
              }),
            },
            filterTransaction(transaction) {
              if (
                readyRef.current &&
                transaction.docChanged &&
                scroller.closest("[data-parked-visual]")
              )
                return false;
              // Initialization and applyExternalValue run with ready=false.
              // Shared text remains a live projection in reading mode; local
              // typing, toolbar, checkbox, history and node commands do not.
              return (
                (!readOnlyRef.current && !needsCaret) ||
                !readyRef.current ||
                !transaction.docChanged ||
                (finishingComposition &&
                  (typeof transaction.getMeta("composition") === "number" ||
                    forwardingCodeComposition))
              );
            },
            appendTransaction(transactions, previousState, currentState) {
              if (
                !readyRef.current ||
                previousState.doc.eq(currentState.doc) ||
                !transactions.some((transaction) => transaction.docChanged)
              ) {
                return null;
              }
              // A trailing caret paragraph and view-only table widths must
              // never dirty a file. Compare canonical text only on a real edit.
              if (onlyAddsEmptyTrailingParagraph(previousState.doc, currentState.doc)) {
                return null;
              }
              reusedHistory = false;
              noteEarlyInteraction();
              const serialize = ctx.get(serializerCtx);
              const previous =
                serializedValueRef.current ??
                markdownSerializer.serialize(
                  withoutEditorTrailingParagraph(previousState.doc),
                  serialize,
                );
              const markdown = markdownSerializer.serialize(
                withoutEditorTrailingParagraph(currentState.doc),
                serialize,
              );
              if (serializedValueRef.current === null) {
                if (!spelling.original)
                  spelling.reset(editorValueRef.current, joinFrontMatter(header, previous));
                references = referenceSpelling(
                  editorValueRef.current.slice(header.length),
                  previous,
                  captured,
                  (sample) => serialize(ctx.get(parserCtx)(sample)),
                );
              }
              const order = transactions
                .find((tr) => tr.getMeta("exactMarkdown"))
                ?.getMeta("exactMarkdown");
              if (typeof order === "string")
                spelling.rememberOrder(order, joinFrontMatter(header, markdown));
              serializedValueRef.current = markdown;
              if (markdown !== previous) {
                const canonical = joinFrontMatter(header, markdown);
                const restoredValue = spelling.restore(canonical);
                const projected = references?.(markdown);
                editorValueRef.current =
                  projected && canonical === restoredValue
                    ? joinFrontMatter(header, projected)
                    : restoredValue;
                if (!pendingExternalValue && isActiveEditorSurface(scroller))
                  onChangeRef.current(editorValueRef.current);
              }
              return null;
            },
            view(initialView) {
              updateTypingCompletion(initialView);
              updateTableSelection(initialView);
              return {
                update(view, previousState) {
                  const changed = !previousState.doc.eq(view.state.doc);
                  if (changed) refreshFind();
                  if (changed || !previousState.selection.eq(view.state.selection)) {
                    reportView(view);
                    updateTypingCompletion(view);
                    updateTableSelection(view);
                  }
                },
              };
            },
          }),
      ),
    );

    crepeRef.current = crepe;
    const updateFindTarget = () => {
      const view = editorViewRef.current;
      if (!view) return;
      const target = visualFindTarget(
        view,
        scroller,
        () => composing || Boolean(pendingExternalValue),
      );
      findTargetRef.current = readOnlyRef.current
        ? { ...target, replace: undefined }
        : target;
    };
    syncReadOnlyRef.current = () => {
      const { scrollTop, scrollLeft } = scroller;
      const view = editorViewRef.current;
      if (
        readOnlyRef.current &&
        view?.editable &&
        (composing || view.composing || compositionFrame)
      ) {
        // Finish only the composition already in progress before locking.
        // PM skips compositionend once editable=false, so let its public event
        // path schedule the final DOM read while it can still handle that end.
        finishingComposition = true;
        if (view.composing) view.dispatchEvent(new CompositionEvent("compositionend"));
        onCompositionEnd();
        // The observer only reads text mutations while view.editable is true.
        // Keep it enabled for this queued composition flush; capture handlers
        // already block new input, and the transaction filter only permits its
        // composition-tagged changes. Lock the native surface after that frame.
        updateFindTarget();
        return;
      }
      const unlock =
        view &&
        crepe.readonly &&
        !readOnlyRef.current &&
        initialViewRestoredRef.current &&
        isActiveEditorSurface(scroller) &&
        !composing &&
        !view.composing;
      const range = unlock ? view.dom.ownerDocument.getSelection() : null;
      let readingRange: ReturnType<typeof selectionFor> | undefined;
      if (
        view &&
        range &&
        !range.isCollapsed &&
        range.anchorNode &&
        range.focusNode &&
        view.dom.contains(range.anchorNode) &&
        view.dom.contains(range.focusNode) &&
        !range.anchorNode.parentElement?.closest(".cm-editor")
      ) {
        const anchor = view.posAtDOM(range.anchorNode, range.anchorOffset);
        const head = view.posAtDOM(range.focusNode, range.focusOffset);
        if (anchor >= 0 && head >= 0) readingRange = selectionFor(view, anchor, head);
      }
      if (crepe.readonly !== readOnlyRef.current) crepe.setReadonly(readOnlyRef.current);
      syncCodeReadOnly();
      localizeCodeControls();
      updateFindTarget();
      if (view) {
        if (unlock) {
          const bounds = scroller.getBoundingClientRect();
          if (readingClick !== undefined && readingClick > view.state.doc.content.size)
            readingClick = undefined;
          const caret = view.coordsAtPos(
            readingRange?.head ?? readingClick ?? view.state.selection.head,
          );
          needsCaret = false;
          if (
            bounds.height > 0 &&
            (caret.bottom <= bounds.top || caret.top >= bounds.bottom)
          ) {
            const next = visualViewportPosition(view, scroller, true);
            if (next === null || !view.state.doc.resolve(next).parent.inlineContent)
              needsCaret = true;
            else view.dispatch(view.state.tr.setSelection(selectionFor(view, next)));
          } else if (readingRange || readingClick !== undefined) {
            view.dispatch(
              view.state.tr.setSelection(readingRange ?? selectionFor(view, readingClick!)),
            );
          }
          readingClick = undefined;
          if (
            !needsCaret &&
            latestAutofocusRef.current &&
            !view.dom.ownerDocument.activeElement?.closest(
              "input, textarea, [role=dialog], dialog",
            )
          )
            view.focus();
        }
        updateTypingCompletion(view);
        updateTableSelection(view);
      }
      scroller.scrollTop = scrollTop;
      scroller.scrollLeft = scrollLeft;
    };
    crepe.setReadonly(readOnlyRef.current);

    const serializeView = (view: EditorView) =>
      crepe.editor.action((ctx) =>
        joinFrontMatter(
          header,
          markdownSerializer.serialize(
            withoutEditorTrailingParagraph(view.state.doc),
            ctx.get(serializerCtx),
          ),
        ),
      );
    const applyExternalValue = (view: EditorView, nextValue: string) => {
      const { scrollTop, scrollLeft } = scroller;
      const wasReady = readyRef.current;
      readyRef.current = false;
      try {
        const edits = linkEditsRef.current;
        const nextHeader = frontMatter(nextValue);
        // A full source reparse must replace the old reference map. A
        // verified plain paragraph edit preserves its link ordinals.
        if (references || captured?.spans) captured = undefined;
        applySharedVisualText(
          crepe,
          view,
          editorValueRef.current.slice(header.length),
          nextValue.slice(nextHeader.length),
          matchesLinkEdits(editorValueRef.current, nextValue, edits),
          (input) => {
            captured = undefined;
            captureInput = input.includes("]:") ? input : undefined;
          },
        );
        header = nextHeader;
        paintHighlights(view, highlightsRef.current, nextValue);
        editorValueRef.current = nextValue;
        markdownSerializer.clear();
        prepared = false;
        serializedValueRef.current = null;
        references = undefined;
        spelling.original = undefined;
        reusedHistory = false;
      } finally {
        captureInput = undefined;
        readyRef.current = wasReady;
        scroller.scrollTop = scrollTop;
        scroller.scrollLeft = scrollLeft;
      }
    };
    syncValueRef.current = (nextValue) => {
      const view = editorViewRef.current;
      if (!view || !readyRef.current) return;
      if (pendingExternalValue) {
        pendingExternalValue.value = nextValue;
        return;
      }
      if (nextValue === editorValueRef.current) return;
      if (composing || view.composing || finishingComposition) {
        pendingExternalValue = {
          base: serializeView(view),
          value: nextValue,
        };
        return;
      }
      applyExternalValue(view, nextValue);
    };
    const onCompositionStart = () => {
      pointerSelection = undefined;
      if (readOnlyRef.current) return;
      noteEarlyInteraction();
      composing = true;
      window.cancelAnimationFrame(compositionFrame);
    };
    const onCompositionEnd = () => {
      composing = false;
      window.cancelAnimationFrame(compositionFrame);
      compositionFrame = window.requestAnimationFrame(() => {
        compositionFrame = 0;
        const pending = pendingExternalValue;
        const view = editorViewRef.current;
        finishingComposition = false;
        if (!view || composing || cancelled) return;
        if (pending && isActiveEditorSurface(scroller)) {
          pendingExternalValue = null;
          const merged = mergeCompositionChange(
            pending.base,
            serializeView(view),
            pending.value,
          );
          applyExternalValue(view, merged);
          if (merged !== pending.value) onChangeRef.current(merged);
        }
        if (readOnlyRef.current) syncReadOnlyRef.current();
      });
    };
    resetCompositionRef.current = () => {
      composing = false;
      window.cancelAnimationFrame(compositionFrame);
      compositionFrame = 0;
      finishingComposition = false;
      pendingExternalValue = null;
    };

    const onScroll = () => {
      if (readOnlyRef.current) readingClick = undefined;
      // Pause the sliced work throughout a fling. Waiting for focus alone
      // would leave a click followed immediately by typing on the cold path.
      if (longDocument && !prepared && serializedValueRef.current === null)
        prepareLiterals();
      const top = scroller.scrollTop;
      // WebKit can deliver a scrollbar or keyboard scroll before the first
      // restore frame, without a wheel or pointer event on the editor. Don't
      // focus the old selection and send the viewport back to the beginning.
      if (!initialViewRestoredRef.current && readyRef.current && top > 0) {
        scrolledBeforeRestore = true;
        noteEarlyInteraction();
      }
      mermaidPreview.onScroll(top);
      imageViewport.onScroll(top);
      math.onScroll(top);
      const view = editorViewRef.current;
      if (view) reportView(view, true);
    };
    const insertSavedImage = (
      view: EditorView,
      selection: VisualEditorSelectionRange,
      markdown: string,
    ) => {
      if (readOnlyRef.current) return;
      const images = markdown
        .split("\n\n")
        .map((value) =>
          imagePayloadFromUploadResult(
            value,
            initial.locale === "zh-CN" ? "图片链接格式无法识别" : "Invalid image link",
          ),
        );
      const nodes = crepe.editor.action((ctx) =>
        images.map((image) => imageSchema.type(ctx).create(image)),
      );
      const tr = closeHistory(view.state.tr).setSelection(
        selectionFor(view, selection.from, selection.to),
      );
      if (nodes.length === 1) tr.replaceSelectionWith(nodes[0]!);
      else if (selectedTableContext(view))
        tr.replaceSelection(new Slice(Fragment.fromArray(nodes), 0, 0));
      else
        tr.replaceSelection(
          new Slice(
            Fragment.fromArray(
              nodes.map((node) => view.state.schema.nodes.paragraph!.create(null, node)),
            ),
            1,
            1,
          ),
        );
      view.dispatch(tr.setMeta("uiEvent", "paste"));
    };
    applyImageInsertRequestRef.current = () => {
      const request = imageInsertRequestRef.current;
      const view = editorViewRef.current;
      if (
        !request ||
        !view ||
        !isActiveEditorSurface(scroller) ||
        cancelled ||
        !readyRef.current ||
        !initialViewRestoredRef.current ||
        consumedImageInsertRef.current === request.id
      ) {
        return;
      }
      consumedImageInsertRef.current = request.id;
      try {
        if (
          request.documentId !== documentLocation.path ||
          readOnlyRef.current ||
          request.editorMode !== "visual" ||
          request.expectedText !== editorValueRef.current ||
          !request.markdown.trim()
        ) {
          return;
        }
        insertSavedImage(view, request.selection, request.markdown);
      } catch (error: unknown) {
        if (error instanceof Error) onPasteErrorRef.current?.(error.message);
      } finally {
        onImageInsertConsumedRef.current?.(request.id);
      }
    };
    const requestImages = (
      view: EditorView,
      paste: NonNullable<typeof onImagePasteRef.current>,
      pasteKind: ClipboardImagePasteKind,
    ) => {
      const selection = { from: view.state.selection.from, to: view.state.selection.to };
      const originalDocument = view.state.doc;
      void paste(selection, pasteKind)
        .then((markdown) => {
          if (
            cancelled ||
            readOnlyRef.current ||
            !isActiveEditorSurface(scroller) ||
            !markdown.trim()
          )
            return;
          const currentView = editorViewRef.current;
          if (currentView !== view || currentView.composing) return;
          if (
            currentView.state.doc !== originalDocument ||
            currentView.state.selection.from !== selection.from ||
            currentView.state.selection.to !== selection.to
          ) {
            throw new Error(
              initial.locale === "zh-CN"
                ? "图片已保存，但文档在等待期间发生了变化，未插入旧位置。请重新粘贴。"
                : "The image was saved, but the document changed while waiting. Paste again to insert it.",
            );
          }
          insertSavedImage(currentView, selection, markdown);
        })
        .catch((error: unknown) => {
          if (
            cancelled ||
            !isActiveEditorSurface(scroller) ||
            editorViewRef.current !== view
          )
            return;
          const message =
            error instanceof Error ? error.message : initial.messages.imagePasteFailed;
          onPasteErrorRef.current?.(message);
        });
    };
    const disposeAppend = installAppend(scroller, (value, markdown) => {
      const view = editorViewRef.current;
      if (
        !view ||
        !readyRef.current ||
        readOnlyRef.current ||
        !view.editable ||
        view.composing ||
        composing ||
        finishingComposition ||
        compositionFrame ||
        pendingExternalValue ||
        !isActiveEditorSurface(scroller) ||
        editorValueRef.current !== value
      )
        return false;
      const blocks = crepe.editor.action((ctx) => ctx.get(parserCtx)(markdown)).content;
      const { doc, selection } = view.state;
      const pos = withoutEditorTrailingParagraph(doc).content.size;
      const tr = closeHistory(view.state.tr).insert(pos, blocks);
      if (!tr.docChanged) return false;
      view.dispatch(tr.setSelection(selection.map(tr.doc, tr.mapping)));
      view.dispatch(closeHistory(view.state.tr).setMeta("addToHistory", false));
      return true;
    });
    const disposeImages = installImageCollection(scroller, (plan, commit) => {
      const view = editorViewRef.current;
      if (
        !view ||
        !readyRef.current ||
        readOnlyRef.current ||
        !view.editable ||
        view.composing ||
        composing ||
        finishingComposition ||
        compositionFrame ||
        pendingExternalValue ||
        !isActiveEditorSurface(scroller) ||
        editorValueRef.current !== plan.text
      )
        return false;
      // A reference image can resolve to the same src as a direct image.
      // Fail closed on ambiguous counts instead of changing a definition.
      const expected = new Map<string, { count: number; after: string }>();
      for (const edit of plan.edits) {
        const entry = expected.get(edit.before);
        if (entry && entry.after !== edit.after) return false;
        expected.set(edit.before, { count: (entry?.count ?? 0) + 1, after: edit.after });
      }
      const positions: { pos: number; after: string }[] = [];
      view.state.doc.descendants((node, pos) => {
        if (node.type.name !== "image") return !node.isLeaf;
        const edit = expected.get(node.attrs.src);
        if (edit) {
          edit.count--;
          positions.push({ pos, after: edit.after });
        }
        return false;
      });
      if ([...expected.values()].some((e) => e.count !== 0)) return false;
      if (!commit) return true;
      const tr = closeHistory(view.state.tr);
      for (const { pos, after } of positions) tr.setNodeAttribute(pos, "src", after);
      view.dispatch(tr.setMeta("exactMarkdown", plan.after));
      view.dispatch(closeHistory(view.state.tr).setMeta("addToHistory", false));
      return true;
    });
    const disposeMove = installSectionMove(scroller, (move) => {
      const view = editorViewRef.current;
      if (
        !view ||
        !readyRef.current ||
        readOnlyRef.current ||
        !view.editable ||
        view.composing ||
        composing ||
        finishingComposition ||
        compositionFrame ||
        pendingExternalValue ||
        !isActiveEditorSurface(scroller) ||
        editorValueRef.current !== move.text
      )
        return false;
      const { doc, selection } = view.state;
      const offsets: number[] = [];
      let valid = true;
      doc.forEach((node, pos) => {
        if (node.type.name !== "heading") return;
        if (node.attrs.level !== move.items[offsets.length]?.level) valid = false;
        offsets.push(pos);
      });
      if (!valid || offsets.length !== move.items.length) return false;
      const a = offsets[move.first]!,
        b = offsets[move.second]!,
        c = offsets[move.end] ?? withoutEditorTrailingParagraph(doc).content.size;
      if (
        !selection.empty &&
        [a, b, c].some((boundary) => selection.from < boundary && selection.to >= boundary)
      )
        return false;
      const remap = (p: number) => (p < a || p >= c ? p : p < b ? p + c - b : p - b + a);
      const tr = closeHistory(view.state.tr).replaceWith(
        a,
        c,
        doc.content.cut(b, c).append(doc.content.cut(a, b)),
      );
      const next = TextSelection.between(
        tr.doc.resolve(remap(selection.anchor)),
        tr.doc.resolve(remap(selection.head)),
      );
      view.dispatch(tr.setSelection(next).setMeta("exactMarkdown", move.after));
      view.dispatch(closeHistory(view.state.tr).setMeta("addToHistory", false));
      return true;
    });
    const disposeLocalImages = installLocalImages(
      scroller,
      (kind, event) => {
        const view = editorViewRef.current;
        const paste = onImagePasteRef.current;
        if (
          !view ||
          !paste ||
          readOnlyRef.current ||
          needsCaret ||
          view.composing ||
          !view.editable ||
          (event?.target instanceof Element && event.target.closest(".cm-editor"))
        )
          return false;
        if (event) {
          const hit = view.posAtCoords({ left: event.clientX, top: event.clientY });
          if (!hit) return false;
          const selection = selectionFor(view, hit.pos);
          if (selection.$from.parent.type.spec.code) return false;
          view.dispatch(view.state.tr.setSelection(selection));
        }
        requestImages(view, paste, kind);
        return true;
      },
      () => {
        if (!readOnlyRef.current)
          onPasteErrorRef.current?.(
            initial.locale === "zh-CN"
              ? "请在正文中插入至多 32 张本地图片。"
              : "Insert up to 32 local images in the document.",
          );
      },
    );
    const onPaste = (event: ClipboardEvent) => {
      if (readOnlyRef.current || needsCaret) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      if (
        composing ||
        editorViewRef.current?.composing ||
        pendingExternalValue ||
        finishingComposition
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
        onPasteRejectedRef.current?.(
          initial.locale === "zh-CN"
            ? "请结束组词后再粘贴。"
            : "Finish composing before pasting.",
        );
        return;
      }
      let text = event.clipboardData?.getData("text/plain") ?? "";
      if (
        isOversizedInlineImagePaste(text) ||
        isOversizedInlineImagePaste(event.clipboardData?.getData("text/html") ?? "")
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
        onPasteRejectedRef.current?.(initial.messages.oversizedPaste);
        return;
      }
      const paste = onImagePasteRef.current;
      const pasteKind = clipboardImagePasteKind(event.clipboardData);
      const element = event.target instanceof Element ? event.target : null;
      const targetView = editorViewRef.current;
      if (!pasteKind && targetView && !element?.closest(".cm-editor")) {
        let html = event.clipboardData?.getData("text/html") ?? "";
        const ideSource = event.clipboardData?.getData("vscode-editor-data");
        const format = targetView.state.selection.$from.parent.type.spec.code
          ? "plain"
          : (pasteFormats.get(event) ?? (ideSource ? "plain" : "auto"));
        if (format !== "plain") {
          const rebased = rebaseClipboard(text, html, documentLocation.path);
          if (rebased !== undefined) {
            text = rebased;
            html = "";
          }
        } else html = "";
        if (format === "markdown") html = "";
        const cell = selectedTableContext(targetView);
        if (!text && !html) {
          event.preventDefault();
          event.stopImmediatePropagation();
          return;
        }
        const rich =
          format === "auto" &&
          !targetView.composing &&
          !targetView.state.selection.$from.parent.type.spec.code
            ? normalizeRichPaste(html, Boolean(cell))
            : undefined;
        if (rich !== undefined && rich !== null && !rich.trim()) {
          event.preventDefault();
          event.stopImmediatePropagation();
          return;
        }
        if (rich === null) {
          event.preventDefault();
          event.stopImmediatePropagation();
          onPasteRejectedRef.current?.(
            initial.locale === "zh-CN"
              ? "无法还原网页公式，请复制 Markdown 原文再粘贴。"
              : "Formula source unavailable. Copy and paste the Markdown source.",
          );
          return;
        }
        if (rich) html = rich;
        const cleaned = transientImageHtml(html);
        if (cleaned !== null) {
          event.preventDefault();
          event.stopImmediatePropagation();
          if (cleaned && !cell) pasteHtml(targetView, cleaned, event);
          else if (text && !/^\s*(?:blob:|data:image\/|\uFFFC)/i.test(text)) {
            const single = prepareGridPaste(
              targetView.state,
              cell,
              text,
              "",
              initial.locale === "zh-CN",
            );
            if (!single) targetView.pasteText(text, event);
            else if (typeof single !== "string" && !single.confirmation)
              targetView.dispatch(single.transaction);
          }
          onPasteRejectedRef.current?.(
            initial.locale === "zh-CN"
              ? "已跳过临时图片，请单独粘贴截图或插入本地图片。"
              : "Temporary image skipped. Paste a screenshot or insert a local image.",
          );
          return;
        }
        const grid =
          format === "plain" && !cell
            ? null
            : prepareGridPaste(
                targetView.state,
                cell,
                text,
                html,
                initial.locale === "zh-CN",
                format === "plain",
              );
        if (grid) {
          event.preventDefault();
          event.stopImmediatePropagation();
          if (typeof grid === "string") onPasteRejectedRef.current?.(grid);
          else if (grid.confirmation)
            setPendingGrid({
              ...grid,
              blocked: () =>
                cancelled ||
                editorViewRef.current !== targetView ||
                composing ||
                finishingComposition ||
                !!compositionFrame ||
                !!pendingExternalValue,
            });
          else {
            targetView.dispatch(grid.transaction);
            targetView.dispatch(
              closeHistory(targetView.state.tr).setMeta("addToHistory", false),
            );
          }
          return;
        }
        if (html && !targetView.composing && !composing) {
          event.preventDefault();
          event.stopImmediatePropagation();
          if (!pasteHtml(targetView, html, event))
            onPasteRejectedRef.current?.(
              initial.locale === "zh-CN" ? "无法在此处粘贴。" : "Cannot paste here.",
            );
          return;
        }
        if (text && (format !== "auto" || !html)) {
          event.preventDefault();
          event.stopImmediatePropagation();
          try {
            const raw =
              cell ||
              targetView.state.selection.$from.parent.type.spec.code ||
              /^\s+$/u.test(text);
            const ok = pasteVisualText(targetView, text, raw ? "plain" : format, (value) =>
              crepe.editor.action((ctx) =>
                ctx.get(parserCtx)(normalizeMathDelimiters(value)),
              ),
            );
            if (ok)
              targetView.dispatch(
                closeHistory(targetView.state.tr).setMeta("addToHistory", false),
              );
            else
              onPasteRejectedRef.current?.(
                initial.locale === "zh-CN" ? "无法在此处粘贴。" : "Cannot paste here.",
              );
          } catch {
            onPasteRejectedRef.current?.(
              initial.locale === "zh-CN"
                ? "粘贴失败，请尝试粘贴为纯文本。"
                : "Paste failed. Try plain text.",
            );
          }
          return;
        }
      }
      if (!paste || !pasteKind) return;
      if (element?.closest(".cm-editor")) {
        // A fenced-code CodeMirror selection uses offsets unrelated to the
        // outer ProseMirror selection. Never replace a code block by accident.
        // CodeMirror also replaces its selection with empty text for Files-only
        // payloads, so leave those selections untouched without reading native data.
        event.preventDefault();
        event.stopImmediatePropagation();
        if (pasteKind === "image") {
          onPasteErrorRef.current?.(
            initial.locale === "zh-CN"
              ? "请将光标移到代码块外的正文后粘贴图片。"
              : "Move the cursor outside the code block to paste an image.",
          );
        }
        return;
      }

      event.preventDefault();
      event.stopImmediatePropagation();
      const view = editorViewRef.current;
      if (!view) {
        onPasteErrorRef.current?.(initial.messages.imagePasteUnavailable);
        return;
      }

      requestImages(view, paste, pasteKind);
    };

    const openImage = (image: HTMLElement): boolean => {
      const source = image.dataset.visualImageSource;
      const openVisual = onOpenVisualRef.current;
      if (!source || !openVisual) return false;
      const entry = (node: HTMLElement) => ({
        kind: "image" as const,
        source: node.dataset.visualImageSource!,
        title: node.dataset.visualImageTitle || initial.messages.image,
        reference: node.dataset.visualImageReference,
        documentPath: node.dataset.visualImageDocument,
        imageAlt: node.getAttribute("alt") ?? "",
        imageTitle: node.getAttribute("title") ?? "",
      });
      // Snapshot local references only on explicit open. Don't retain editor
      // nodes or request any of the adjacent pictures here.
      const current = entry(image);
      if (!markdownImagePath(current.documentPath ?? "", current.reference ?? "")) {
        openVisual(current);
        return true;
      }
      const images = Array.from(
        scroller.querySelectorAll<HTMLElement>(
          ".ProseMirror img[data-visual-image-source]",
        ),
      ).filter(
        (node) =>
          markdownImagePath(
            node.dataset.visualImageDocument ?? "",
            node.dataset.visualImageReference ?? "",
          ) !== null,
      );
      const index = images.indexOf(image);
      openVisual(
        index >= 0 && images.length > 1
          ? { ...current, gallery: { index, items: images.map(entry) } }
          : current,
      );
      return true;
    };

    let footnoteReturn: { label: string; origin: Element; top: number } | undefined;
    let latestCopy = 0;
    const reportCopy = (value: string, button?: HTMLElement) => {
      const request = ++latestCopy;
      const finish = (success: boolean) => {
        if (!cancelled && request === latestCopy)
          showCopyResult(success, toolbarLocaleRef.current === "zh-CN", button);
      };
      void copyPlainText(value).then(
        () => finish(true),
        () => finish(false),
      );
    };
    const keepCopySelection = (event: MouseEvent) => {
      if (
        event.button === 0 &&
        event.target instanceof Element &&
        event.target.closest(
          ".milkdown-code-block .copy-button, .milkdown-link-preview .link-icon, .visual-mermaid-preview__open, [data-visual-mermaid-id]",
        )
      )
        event.preventDefault();
    };
    const onPointerLink = (event: MouseEvent) => {
      if (event.button !== 0 && event.button !== 1) return;
      const element = event.target instanceof Element ? event.target : null;
      const origin = element?.closest(
        'sup[data-type="footnote_reference"],dl[data-type="footnote_definition"] > dt',
      );
      if (origin && event.button === 0) {
        const back = origin.tagName === "DT";
        const label = (back ? origin.parentElement : origin)?.getAttribute("data-label");
        if (!label) return;
        event.preventDefault();
        event.stopPropagation();
        if (
          back &&
          footnoteReturn?.label === label &&
          scroller.contains(footnoteReturn.origin)
        ) {
          scroller.scrollTop = footnoteReturn.top;
          footnoteReturn = undefined;
          return;
        }
        const matches = Array.from(
          scroller.querySelectorAll(
            back
              ? 'sup[data-type="footnote_reference"]'
              : 'dl[data-type="footnote_definition"]',
          ),
        ).filter((x) => x.getAttribute("data-label") === label);
        if (!matches.length || (!back && matches.length !== 1)) return;
        footnoteReturn = back ? undefined : { label, origin, top: scroller.scrollTop };
        scroller.scrollTop +=
          matches[0]!.getBoundingClientRect().top -
          scroller.getBoundingClientRect().top -
          36;
        return;
      }
      if (element?.closest(".visual-markdown-image__placeholder")) {
        // Failed images can themselves be links; their actions must not navigate.
        event.preventDefault();
        return;
      }
      if (event.button === 0 && element?.closest(".milkdown-link-preview .link-icon")) {
        event.preventDefault();
        event.stopPropagation();
        const raw = element
          .closest(".link-preview")
          ?.querySelector(".link-display")?.textContent;
        if (raw) reportCopy(raw);
        return;
      }
      const copyButton = element?.closest<HTMLButtonElement>(
        ".milkdown-code-block .copy-button",
      );
      if (copyButton && event.button === 0) {
        const codeBlock = copyButton.closest<HTMLElement>(".milkdown-code-block");
        const codeMirror = codeBlock?.querySelector<HTMLElement>(".cm-editor");
        const codeView = codeMirror ? CodeMirrorView.findFromDOM(codeMirror) : null;
        if (!codeView) return;
        event.preventDefault();
        event.stopPropagation();
        reportCopy(codeView.state.doc.toString(), copyButton);
        return;
      }
      const image = element?.closest<HTMLElement>("[data-visual-image-source]");
      if (image) {
        if (event.button !== 0 || !openImage(image)) return;
        event.preventDefault();
        event.stopPropagation();
        return;
      }

      const mermaidButton = element?.closest<HTMLElement>(
        ".visual-mermaid-preview__open, [data-visual-mermaid-id]",
      );
      if (mermaidButton) {
        if (
          event.button !== 0 ||
          event.ctrlKey ||
          event.composedPath().some((node) => node instanceof Element && node.matches("a"))
        )
          return;
        const source = mermaidPreview.sourceFor(mermaidButton);
        if (!source) return;
        event.preventDefault();
        event.stopPropagation();
        // Preserve the area the reader clicked in a wide flowchart. Keyboard
        // and toolbar activation start at the visible part of the preview.
        const viewport = mermaidButton
          .closest(".milkdown-code-block")
          ?.querySelector<HTMLElement>(".visual-mermaid-preview__viewport");
        let focusX: number | undefined;
        let focusY: number | undefined;
        if (viewport && viewport.scrollWidth > viewport.clientWidth + 1) {
          const clicked =
            event.detail && mermaidButton.hasAttribute("data-visual-mermaid-id");
          const bounds = clicked ? mermaidButton.getBoundingClientRect() : null;
          if (bounds && bounds.height > 0) {
            focusX = (event.clientX - bounds.left) / viewport.scrollWidth;
            focusY = (event.clientY - bounds.top) / bounds.height;
          } else {
            focusX =
              (viewport.scrollLeft + viewport.clientWidth / 2) / viewport.scrollWidth;
          }
        }
        onOpenVisualRef.current?.({
          kind: "mermaid",
          focusX,
          focusY,
          source,
          title: initial.messages.mermaidTitle,
        });
        return;
      }

      // Crepe renders its hover-preview anchor beside ProseMirror, not inside
      // it. Route that anchor too so local links never escape to a WebView tab.
      const link = element?.closest<HTMLAnchorElement>(
        ".ProseMirror a[href], .milkdown-link-preview a.link-display[href]",
      );
      if (!link) return;
      let target = link.getAttribute("href")?.trim();
      // Milkdown deliberately leaves file: links inert in the DOM. Only route
      // local Markdown targets through our document opener. Never follow an
      // empty href, which would reload the WebView and discard unsaved work.
      if (!target) {
        event.preventDefault();
        const view = editorViewRef.current;
        if (!view?.dom.contains(link)) return;
        try {
          const mark = view.state.doc
            .resolve(view.posAtDOM(link, 0))
            .nodeAfter?.marks.find((m) => m.type.name === "link");
          const href: unknown = mark?.attrs.href;
          if (
            typeof href !== "string" ||
            !/^file:\/\/\/[^?#\r\n]+\.(?:md|markdown)(?:#[^\r\n]*)?$/iu.test(href)
          )
            return;
          target = href;
        } catch {
          return;
        }
      }
      if (!onInternalLinkRef.current) return;
      event.preventDefault();
      event.stopPropagation();
      onInternalLinkRef.current(
        target,
        linkDispositionFromPointer(
          event.metaKey || event.ctrlKey,
          event.shiftKey,
          event.button,
        ),
      );
    };

    const onEditorKeyDown = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      const view = editorViewRef.current;
      if (
        view &&
        target === view.dom &&
        !composing &&
        !view.composing &&
        !event.isComposing &&
        event.keyCode !== 229 &&
        (event.metaKey || event.ctrlKey) &&
        event.shiftKey !== event.altKey
      ) {
        const copy = event.code === "KeyC" || event.key.toLowerCase() === "c";
        const paste = event.code === "KeyV" || event.key.toLowerCase() === "v";
        if ((copy && event.shiftKey) || (paste && !readOnlyRef.current)) {
          event.preventDefault();
          event.stopImmediatePropagation();
          if (!event.repeat)
            void executeEditorContextMenuCommand(
              copy ? "copyMarkdown" : event.shiftKey ? "pastePlain" : "pasteMarkdown",
              view.dom,
            ).then((ok) => {
              if (copy && !cancelled)
                showCopyResult(ok, toolbarLocaleRef.current === "zh-CN");
              else if (!ok && !cancelled && isActiveEditorSurface(scroller))
                onPasteRejectedRef.current?.(
                  initial.locale === "zh-CN"
                    ? "剪贴板操作未完成。"
                    : "Clipboard action unavailable.",
                );
            });
          return;
        }
      }
      if (
        !readOnlyRef.current &&
        view?.hasFocus() &&
        !composing &&
        !view.composing &&
        !formattingIsBlocked(event) &&
        target?.closest(".ProseMirror") &&
        !target.closest(".cm-editor, input, textarea, button")
      ) {
        const action = matchFormattingShortcut(event, shortcutsRef.current);
        if (action) {
          event.preventDefault();
          event.stopImmediatePropagation();
          view.dispatch(closeHistory(view.state.tr).setMeta("addToHistory", false));
          runCommand({ command: action });
          view.dispatch(closeHistory(view.state.tr).setMeta("addToHistory", false));
          return;
        }
      }
      if (
        event.target instanceof Element &&
        event.target.closest(".visual-markdown-image__placeholder")
      )
        return;
      const completion =
        readOnlyRef.current || !typingHintsEnabled.current
          ? null
          : typingCompletionRef.current;
      if (
        completion &&
        !composing &&
        !view?.composing &&
        !event.isComposing &&
        event.keyCode !== 229
      ) {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          event.stopImmediatePropagation();
          const direction = event.key === "ArrowDown" ? 1 : -1;
          setCompletion((current) => {
            if (!current) return null;
            const count = current.suggestions.length;
            return {
              ...current,
              selectedIndex: (current.selectedIndex + direction + count) % count,
            };
          });
          return;
        }
        if (event.key === "Enter" || event.key === "Tab") {
          const language = completion.suggestions[completion.selectedIndex]?.id;
          if (language) {
            event.preventDefault();
            event.stopImmediatePropagation();
            acceptFenceLanguage(language);
            return;
          }
        }
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopImmediatePropagation();
          dismissedFencePrefixRef.current = completion.prefix;
          setCompletion(null);
          return;
        }
      }

      if (event.key !== "Enter" && event.key !== " ") return;
      const element = event.target instanceof Element ? event.target : null;
      const image = element?.closest<HTMLElement>("[data-visual-image-source]");
      if (!image || !openImage(image)) return;
      event.preventDefault();
      event.stopPropagation();
    };

    const onEditorCommand = (event: Event) => {
      if (readOnlyRef.current) return;
      if (!(event instanceof CustomEvent)) return;
      const detail = event.detail as VisualEditorCommandDetail | undefined;
      if (!detail || typeof detail.command !== "string") return;
      if (detail.command === "editImage") {
        const element = detail.target instanceof Element ? detail.target : null;
        const image =
          element?.closest<HTMLImageElement>("img") ??
          element
            ?.closest(".visual-markdown-image")
            ?.querySelector<HTMLImageElement>("img");
        const view = editorViewRef.current;
        const target = image && view ? imageEditTarget(image, view) : null;
        if (target) {
          setEditingImage(target);
          event.preventDefault();
        }
        return;
      }
      if (runCommand(detail)) event.preventDefault();
    };

    // WebKit may clear the native range on blur, then put it at the
    // document start before ProseMirror's delayed focus sync. Restore the
    // current model selection before an immediate native input can land there.
    let returningToText = false;
    let pointerSelection: WeakRef<TextSelection> | undefined;
    const rememberTextFocus = (event: FocusEvent) => {
      if (event.target === editorViewRef.current?.dom) {
        pointerSelection = undefined;
        returningToText = true;
        window.clearTimeout(prepareTimer);
      }
    };
    const placeNewCaret = (event: PointerEvent) => {
      noteEarlyInteraction();
      returningToText = false;
      needsCaret = false;
      const view = editorViewRef.current;
      const selection = view?.state.selection;
      pointerSelection =
        event.button === 0 && !readOnlyRef.current && selection instanceof TextSelection
          ? new WeakRef(selection)
          : undefined;
      if (view && readOnlyRef.current && event.button === 0) {
        readingClick = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
      }
    };
    const restoreTextFocus = (event: FocusEvent) => {
      const view = editorViewRef.current;
      if (!returningToText || !view || event.target !== view.dom) return;
      returningToText = false;
      if (
        readyRef.current &&
        view.editable &&
        !readOnlyRef.current &&
        !composing &&
        !view.composing &&
        !compositionFrame &&
        view.state.selection instanceof TextSelection &&
        view.dom.ownerDocument.activeElement === view.dom &&
        !view.dom.ownerDocument.getSelection()?.rangeCount
      )
        view.focus();
    };
    const syncPointerCaret = (event: Event) => {
      // A fast first keystroke can beat selectionchange. Record the native
      // caret before history bookmarks the previous paragraph for Undo.
      const previous = pointerSelection?.deref();
      pointerSelection = undefined;
      if (
        !previous ||
        !(event instanceof InputEvent) ||
        event.inputType !== "insertText" ||
        event.isComposing ||
        composing ||
        compositionFrame
      )
        return;
      const view = editorViewRef.current;
      if (
        !view ||
        event.target !== view.dom ||
        !view.hasFocus() ||
        view.composing ||
        view.state.selection !== previous
      )
        return;
      const range = view.dom.ownerDocument.getSelection();
      const node = range?.focusNode;
      if (
        !range?.isCollapsed ||
        !node ||
        !view.dom.contains(node) ||
        node.parentElement?.closest(".cm-editor, [contenteditable=false]")
      )
        return;
      const pos = view.posAtDOM(node, range.focusOffset);
      if (
        pos >= 0 &&
        pos <= view.state.doc.content.size &&
        (pos !== previous.head || !previous.empty) &&
        view.state.doc.resolve(pos).parent.inlineContent
      )
        view.dispatch(
          view.state.tr
            .setSelection(TextSelection.create(view.state.doc, pos))
            .setMeta("pointer", true),
        );
    };
    const preventReadOnlyMutation = (event: Event) => {
      if (!readOnlyRef.current && !needsCaret) {
        if (pointerSelection) syncPointerCaret(event);
        return;
      }
      event.preventDefault();
      // Keep internal tab drops bubbling to the containing editor group.
      if (event.type !== "drop") event.stopImmediatePropagation();
    };
    scroller.addEventListener("beforeinput", preventReadOnlyMutation, true);
    scroller.addEventListener("cut", preventReadOnlyMutation, true);
    scroller.addEventListener("drop", preventReadOnlyMutation, true);
    scroller.addEventListener("blur", rememberTextFocus, true);
    scroller.addEventListener("pointerdown", placeNewCaret, true);
    scroller.addEventListener("wheel", noteEarlyInteraction, { passive: true });
    scroller.addEventListener("focusin", restoreTextFocus);
    if (longDocument) scroller.addEventListener("focusin", prepareLiterals);
    scroller.addEventListener("scroll", onScroll, { passive: true });
    scroller.addEventListener("compositionstart", onCompositionStart, true);
    scroller.addEventListener("compositionend", onCompositionEnd);
    scroller.addEventListener("paste", onPaste, true);
    scroller.addEventListener("mousedown", keepCopySelection, true);
    scroller.addEventListener("click", onPointerLink, true);
    scroller.addEventListener("auxclick", onPointerLink, true);
    scroller.addEventListener("keydown", onEditorKeyDown, true);
    scroller.addEventListener(VISUAL_EDITOR_COMMAND_EVENT, onEditorCommand);

    const destroyEditor = () => {
      const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx));
      // Milkdown cancels its toolbar observer on destroy, but Floating UI
      // may already be measuring its virtual anchor across an await. Only
      // guard this retiring instance, never live views or the prototype.
      const coordsAtPos = view.coordsAtPos;
      view.coordsAtPos = (pos, side) =>
        view.isDestroyed
          ? { top: 0, right: 0, bottom: 0, left: 0 }
          : coordsAtPos.call(view, pos, side);
      // ProseMirror detaches its generated root with all children intact.
      // Release the rendered document even if a plugin still holds the view.
      void crepe.destroy().then(() => {
        if (view.isDestroyed && !view.dom.isConnected) view.dom.replaceChildren();
      });
    };
    let disposeLinks: (() => void) | undefined;
    let disposeLabel: (() => void) | undefined;
    let disposeClipboard: (() => void) | undefined;
    let disposeToolbar: (() => void) | undefined;
    const creation = crepe.create();
    void creation
      .then(async () => {
        if (cancelled) {
          destroyEditor();
          return;
        }
        const view = crepe.editor.action((ctx) => {
          // The schema has consumed the initial JSON tree. Leaving it in the
          // context duplicates every block for as long as a plugin holds it.
          if (restoredSizes !== undefined) ctx.set(defaultValueCtx, "");
          return ctx.get(editorViewCtx);
        });
        const initialDoc = view.state.doc;
        editorViewRef.current = view;
        const toolbar = selectionToolbar(view);
        if (toolbar) {
          labelSelectionToolbar(toolbar, toolbarLocaleRef.current, shortcutsRef.current);
          disposeToolbar = bindSelectionToolbar(toolbar, view, (key) =>
            toolbarCommands.get(key)?.(),
          );
        }
        disposeClipboard = installVisualClipboard(view);
        disposeLabel = labelLinkPreview(scroller, toolbarLocaleRef.current === "zh-CN");
        paintHighlights(view, highlightsRef.current, editorValueRef.current);
        disposeLinks = installLinks(view.dom, () => {
          const { state } = view,
            sel = state.selection;
          if (
            readOnlyRef.current ||
            view.composing ||
            composing ||
            !readyRef.current ||
            !sel.empty ||
            !view.hasFocus()
          )
            return null;
          const pos = sel.$from,
            parent = pos.parent;
          const link = state.schema.marks.link;
          if (
            !link ||
            !parent.isTextblock ||
            parent.type.spec.code ||
            !parent.type.allowsMarkType(link) ||
            pos
              .marks()
              .some(
                (m) => m.type === link || m.type.spec.code || m.type.name === "inlineCode",
              )
          )
            return null;
          const prefix = parent.textBetween(
            Math.max(0, pos.parentOffset - 520),
            pos.parentOffset,
            "\n",
            "\n",
          );
          const query = linkQuery(
            prefix,
            pos.pos,
            parent.textBetween(
              pos.parentOffset,
              Math.min(parent.content.size, pos.parentOffset + 2),
              "\n",
              "\n",
            ),
          );
          if (!query) return null;
          return {
            ...query,
            rect: () => view.coordsAtPos(pos.pos),
            insert: (label, href) => {
              const marks = link.create({ href }).addToSet(pos.marks());
              const tr = closeHistory(state.tr).replaceWith(
                query.from,
                query.to,
                state.schema.text(label, marks),
              );
              tr.setSelection(TextSelection.create(tr.doc, query.from + label.length));
              view.dispatch(tr.removeStoredMark(link));
            },
          };
        });
        // The initial pass already covers mounted controls. Watching the
        // initial document insertion also queued every paragraph for inspection.
        codeControlObserver.observe(editorRoot, {
          characterData: true,
          childList: true,
          subtree: true,
        });
        math.beforeFirstLayout();
        syncReadOnlyRef.current();

        const latestValue = latestValueRef.current;
        if (latestValue !== editorValueRef.current) {
          applyExternalValue(view, latestValue);
        }
        // Edits and shared updates must be tracked even during a cold font load.
        readyRef.current = true;
        finishOpening();
        // WebKit's first focus after paint can restyle the whole editable
        // tree. For a new image note with no position to restore, establish
        // the requested focus during mount, before font measurement. Never
        // move focus from another control or a parked/background editor.
        const start = initial.initialView;
        if (
          hasImages &&
          largeWebKitDocument &&
          latestAutofocusRef.current &&
          !readOnlyRef.current &&
          !latestRevealRef.current &&
          !start?.semanticPosition &&
          !start?.scrollTop &&
          !start?.selectionFrom &&
          !start?.selectionTo &&
          !document.hidden &&
          document.activeElement === document.body &&
          isActiveEditorSurface(scroller)
        ) {
          view.dom.focus({ preventScroll: true });
        }
        // Cold jumps can lead straight to input before the first idle slice.
        // Stage only cheap, independent blocks within a small startup budget.
        if (
          largeWebKitDocument &&
          !readOnlyRef.current &&
          !document.hidden &&
          isActiveEditorSurface(scroller) &&
          initialDoc === view.state.doc
        ) {
          const until = performance.now() + 8;
          const parts = markdownSerializer.prepare(initialDoc);
          do {
            prepared = !!parts.next().done;
          } while (!prepared && performance.now() < until);
        }
        const sizes = await math.mounted();
        const equations = math.takeEquationSizes();
        measuredSizes = sizes;
        if (cancelled) return;
        if (
          (restoredSizes === undefined || sizes.length > restoredSizes) &&
          initialDoc === view.state.doc &&
          initial.value === latestValueRef.current
        ) {
          initial.visualDocumentCache?.remember(
            documentLocation.path,
            initial.value,
            initialDoc,
            sizes,
            captured,
            equations,
          );
        }

        // Occluded WKWebViews may suspend animation frames even though the
        // editor is accepting input. Do not let a late frame reset live edits.
        const restore = () => {
          const nextView = editorViewRef.current;
          if (!nextView || cancelled || initialViewRestoredRef.current) return;
          if (!interactedBeforeRestore && isActiveEditorSurface(scroller))
            restoreVisualView(
              nextView,
              scroller,
              initial.initialView,
              latestAutofocusRef.current,
            );
          // Link requests can arrive after creation but before this frame. Restore
          // the baseline first, then consume only the latest pending navigation.
          initialViewRestoredRef.current = true;
          const requestedReveal = latestRevealRef.current;
          if (
            isActiveEditorSurface(scroller) &&
            requestedReveal &&
            consumedRevealRef.current !== requestedReveal.requestId &&
            (requestedReveal.requestId === supersededReveal ||
              revealInEditor(
                editorRoot,
                scroller,
                nextView,
                requestedReveal,
                latestAutofocusRef.current,
              ))
          ) {
            consumedRevealRef.current = requestedReveal.requestId;
            onRevealConsumedRef.current?.(requestedReveal.requestId);
          }
          reportView(
            nextView,
            scrolledBeforeRestore &&
              (!requestedReveal || requestedReveal.requestId === supersededReveal),
          );
          refreshFind();
          updateTypingCompletion(nextView);
          applyImageInsertRequestRef.current();
          prepareLiterals();
        };
        cancelScheduled = scheduleInitialRestore(restore);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          finishOpening();
          setCreationError(readableError(error, initial.messages.creationErrorFallback));
        }
      });

    return () => {
      if (
        editorViewRef.current &&
        readyRef.current &&
        !pendingExternalValue &&
        (restored || serializedValueRef.current !== null) &&
        !(reusedHistory && restored?.stillCached())
      ) {
        rememberVisualHistory(
          initial.historySlot,
          editorValueRef.current,
          editorViewRef.current.state,
          measuredSizes,
          spelling.original,
          references?.snapshot() ?? captured,
        );
      }
      cancelled = true;
      markdownSerializer.clear();
      readyRef.current = false;
      initialViewRestoredRef.current = false;
      cancelScheduled?.();
      window.cancelAnimationFrame(compositionFrame);
      diagramController.current = null;
      mermaidPreview.dispose();
      imageViewport.destroy();
      math.destroy();
      codeControlObserver.disconnect();
      disposeLinks?.();
      disposeClipboard?.();
      disposeLabel?.();
      disposeToolbar?.();
      disposeLinkField();
      scroller.removeEventListener("beforeinput", preventReadOnlyMutation, true);
      scroller.removeEventListener("cut", preventReadOnlyMutation, true);
      scroller.removeEventListener("drop", preventReadOnlyMutation, true);
      window.clearTimeout(prepareTimer);
      document.removeEventListener("visibilitychange", resumeBackgroundWork);
      scroller.removeEventListener("input", mermaidPreview.onInteraction, true);
      scroller.removeEventListener("compositionstart", mermaidPreview.onInteraction, true);
      resumeBackgroundWorkRef.current = () => {};
      scroller.removeEventListener("blur", rememberTextFocus, true);
      scroller.removeEventListener("pointerdown", placeNewCaret, true);
      scroller.removeEventListener("wheel", noteEarlyInteraction);
      scroller.removeEventListener("focusin", restoreTextFocus);
      scroller.removeEventListener("focusin", prepareLiterals);
      scroller.removeEventListener("scroll", onScroll);
      scroller.removeEventListener("compositionstart", onCompositionStart, true);
      scroller.removeEventListener("compositionend", onCompositionEnd);
      disposeLocalImages();
      disposeAppend();
      disposeImages();
      disposeMove();
      scroller.removeEventListener("paste", onPaste, true);
      scroller.removeEventListener("mousedown", keepCopySelection, true);
      scroller.removeEventListener("click", onPointerLink, true);
      scroller.removeEventListener("auxclick", onPointerLink, true);
      scroller.removeEventListener("keydown", onEditorKeyDown, true);
      scroller.removeEventListener(VISUAL_EDITOR_COMMAND_EVENT, onEditorCommand);
      editorViewRef.current = null;
      findTargetRef.current = null;
      syncValueRef.current = () => {};
      syncReadOnlyRef.current = () => {};
      resetCompositionRef.current = () => {};
      applyImageInsertRequestRef.current = () => {};
      crepeRef.current = null;
      if (crepe.editor.status === "Created") destroyEditor();
    };
  }, [
    acceptFenceLanguage,
    findTargetRef,
    refreshFind,
    runCommand,
    setCompletion,
    installLinks,
  ]);

  useLayoutEffect(() => {
    resetCompositionRef.current();
    syncValueRef.current(value);
    // Reattachment invalidates an old IME merge before consuming current text.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [surfaceActivation]);

  useLayoutEffect(() => {
    syncValueRef.current(value);
  }, [value]);

  // Rebind unchanged nodes only after the new references have reached ProseMirror.
  useLayoutEffect(() => {
    for (const rebind of locationRef.current.images) rebind();
  }, [imageBase]);

  useEffect(() => {
    if (surfaceActivation === undefined || !initialViewRestoredRef.current) return;
    const view = editorViewRef.current;
    const scroller = scrollerRef.current;
    if (!view || !scroller) return;
    initialViewRestoredRef.current = false;
    restoreVisualView(view, scroller, initialView, autofocus);
    initialViewRestoredRef.current = true;
    onViewChangeRef.current?.(visualSnapshot(view, scroller));
    resumeBackgroundWorkRef.current();
    // Apply the activation snapshot once, not on subsequent selection reports.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [surfaceActivation]);

  useEffect(() => {
    applyImageInsertRequestRef.current();
  }, [imageInsertRequest]);

  useEffect(() => {
    const editorRoot = editorRootRef.current;
    const scroller = scrollerRef.current;
    const view = editorViewRef.current;
    if (
      !reveal ||
      !editorRoot ||
      !scroller ||
      !view ||
      !readyRef.current ||
      !initialViewRestoredRef.current ||
      consumedRevealRef.current === reveal.requestId
    ) {
      return;
    }
    if (revealInEditor(editorRoot, scroller, view, reveal, latestAutofocusRef.current)) {
      consumedRevealRef.current = reveal.requestId;
      onRevealConsumedRef.current?.(reveal.requestId);
    }
  }, [reveal]);

  return (
    <div
      className="visual-markdown-editor-frame"
      data-tools-hidden={find.open || pendingGrid ? "true" : undefined}
    >
      {openingLongDocument && (
        <div className="visual-opening" role="status" hidden>
          {locale === "zh-CN" ? "正在排版长文…" : "Laying out document…"}
        </div>
      )}
      {pendingGrid && !readOnly && (
        <dialog
          ref={gridDialog}
          aria-label={locale === "zh-CN" ? "粘贴表格" : "Paste table"}
          className="image-reference-dialog"
          onCancel={() => finishGridPaste(false)}
        >
          <h2>{locale === "zh-CN" ? "粘贴表格" : "Paste table"}</h2>
          <p>{pendingGrid.confirmation}</p>
          {pendingGrid.preview && (
            <div className="grid-paste-preview">
              <table>
                <caption>
                  {locale === "zh-CN" ? "粘贴区域" : "Pasted cells"} ·{" "}
                  {pendingGrid.preview.length} × {pendingGrid.preview[0]!.length}
                  {pendingGrid.preview.length > 8 || pendingGrid.preview[0]!.length > 6
                    ? locale === "zh-CN"
                      ? "（部分预览）"
                      : " (sample)"
                    : ""}
                </caption>
                <tbody>
                  {pendingGrid.preview.slice(0, 8).map((row, i) => (
                    <tr key={i}>
                      {row.slice(0, 6).map((value, j) => (
                        <td key={j}>
                          {value.length > 100 ? value.slice(0, 100) + "…" : value}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <footer>
            <button type="button" onClick={() => finishGridPaste(false)}>
              {locale === "zh-CN" ? "取消" : "Cancel"}
            </button>
            <button type="button" onClick={() => finishGridPaste(true)}>
              {locale === "zh-CN" ? "确认粘贴" : "Paste"}
            </button>
          </footer>
        </dialog>
      )}
      {!readOnly && editingImage && (
        <ImageReferenceDialog
          target={editingImage}
          locale={locale}
          onClose={closeImageEditor}
        />
      )}
      <FindBar find={find} locale={locale} readOnly={readOnly} />
      {!readOnly && (tableSelection || tablePanel === "insert") && (
        <div className="visual-markdown-editor__table-tools-anchor" ref={tableToolsRef}>
          {tableSelection && tablePanel === "tools" && (
            <div
              aria-label={messages.tableTools}
              className="visual-markdown-editor__table-tools"
              onMouseDownCapture={(event) => event.preventDefault()}
              role="group"
            >
              <button
                className="visual-markdown-editor__table-button visual-markdown-editor__table-button--size"
                aria-haspopup="dialog"
                title={messages.tableSize}
                type="button"
                onClick={() => {
                  setTableResizeDraft({
                    rows: tableSelection.rows,
                    columns: tableSelection.columns,
                  });
                  setTableGridHover({
                    rows: tableSelection.rows,
                    columns: tableSelection.columns,
                  });
                  setTablePanel("resize");
                }}
              >
                <span>{messages.tableSize}</span>
                <span>
                  {tableSelection.rows} × {tableSelection.columns} ›
                </span>
              </button>
              <div className="visual-markdown-editor__table-actions">
                <span>{locale === "zh-CN" ? "列对齐" : "Alignment"}</span>
                {(
                  [
                    ["left", "alignTableLeft", messages.alignTableLeft],
                    ["center", "alignTableCenter", messages.alignTableCenter],
                    ["right", "alignTableRight", messages.alignTableRight],
                  ] as const
                ).map(([alignment, command, label]) => (
                  <button
                    aria-label={label}
                    aria-pressed={tableSelection.alignment === alignment}
                    className="visual-markdown-editor__table-button visual-markdown-editor__table-button--icon"
                    key={alignment}
                    onClick={() => runCommand({ command })}
                    title={label}
                    type="button"
                  >
                    <span
                      aria-hidden="true"
                      className="visual-markdown-editor__table-align-icon"
                      data-alignment={alignment}
                    >
                      <i />
                      <i />
                      <i />
                    </span>
                  </button>
                ))}
              </div>
              {(
                [
                  [
                    "addRowAfter",
                    messages.addTableRow,
                    "deleteRow",
                    messages.deleteTableRow,
                  ],
                  [
                    "addColumnAfter",
                    messages.addTableColumn,
                    "deleteColumn",
                    messages.deleteTableColumn,
                  ],
                ] as const
              ).map(([add, addLabel, remove, removeLabel]) => (
                <div key={add} className="visual-markdown-editor__table-actions">
                  <button
                    type="button"
                    className="visual-markdown-editor__table-button"
                    onClick={() => runCommand({ command: add })}
                  >
                    {addLabel}
                  </button>
                  <button
                    type="button"
                    className="visual-markdown-editor__table-button visual-markdown-editor__table-remove"
                    onClick={() => runCommand({ command: remove })}
                  >
                    {removeLabel}
                  </button>
                </div>
              ))}
            </div>
          )}
          {tablePanel === "insert" && !tableSelection && (
            <div
              aria-label={messages.tableGrid}
              className="visual-markdown-editor__table-grid-popover visual-markdown-editor__table-grid-popover--insert"
              data-testid="table-grid-popover"
              onMouseDownCapture={(event) => event.preventDefault()}
              role="dialog"
            >
              <strong>
                {messages.tableGridSize(tableGridHover.rows, tableGridHover.columns)}
              </strong>
              <div className="visual-markdown-editor__table-grid" role="grid">
                {Array.from({ length: TABLE_GRID_ROWS }, (_, rowIndex) => {
                  const rows = rowIndex + TABLE_MIN_ROWS;
                  return Array.from({ length: TABLE_GRID_COLUMNS }, (_, columnIndex) => {
                    const columns = columnIndex + TABLE_MIN_COLUMNS;
                    const selected =
                      rows <= tableGridHover.rows && columns <= tableGridHover.columns;
                    return (
                      <button
                        aria-label={messages.tableGridSize(rows, columns)}
                        className="visual-markdown-editor__table-grid-cell"
                        data-selected={String(selected)}
                        key={`${rows}:${columns}`}
                        onClick={() =>
                          runCommand({ command: "insertTable", rows, columns })
                        }
                        onMouseEnter={() => setTableGridHover({ rows, columns })}
                        role="gridcell"
                        type="button"
                      />
                    );
                  });
                })}
              </div>
            </div>
          )}
          {tablePanel === "resize" && tableSelection && (
            <div
              aria-label={messages.tableSize}
              className="visual-markdown-editor__table-grid-popover visual-markdown-editor__table-grid-popover--resize"
              data-testid="table-resize-popover"
              role="dialog"
            >
              <button
                type="button"
                className="visual-markdown-editor__table-button visual-markdown-editor__table-back"
                onClick={() => setTablePanel("tools")}
              >
                ‹ {messages.tableTools}
              </button>
              <form
                className="visual-markdown-editor__table-size-fields"
                onSubmit={(event) => {
                  event.preventDefault();
                  runCommand({ command: "resizeTable", ...tableResizeDraft });
                }}
              >
                <label>
                  <span>{messages.tableRows}</span>
                  <input
                    aria-label={messages.tableRows}
                    max={TABLE_RESIZE_MAX_ROWS}
                    min={TABLE_MIN_ROWS}
                    onChange={(event) => {
                      const value = event.currentTarget.valueAsNumber;
                      setTableResizeDraft((current) => ({ ...current, rows: value }));
                    }}
                    type="number"
                    required
                    value={Number.isNaN(tableResizeDraft.rows) ? "" : tableResizeDraft.rows}
                  />
                </label>
                <label>
                  <span>{messages.tableColumns}</span>
                  <input
                    aria-label={messages.tableColumns}
                    max={TABLE_RESIZE_MAX_COLUMNS}
                    min={TABLE_MIN_COLUMNS}
                    onChange={(event) => {
                      const value = event.currentTarget.valueAsNumber;
                      setTableResizeDraft((current) => ({ ...current, columns: value }));
                    }}
                    type="number"
                    required
                    value={
                      Number.isNaN(tableResizeDraft.columns) ? "" : tableResizeDraft.columns
                    }
                  />
                </label>
                <button className="visual-markdown-editor__table-size-apply" type="submit">
                  {messages.applyTableSize}
                </button>
              </form>
              <div className="visual-markdown-editor__table-grid" role="grid">
                {Array.from({ length: TABLE_GRID_ROWS }, (_, rowIndex) => {
                  const rows = rowIndex + TABLE_MIN_ROWS;
                  return Array.from({ length: TABLE_GRID_COLUMNS }, (_, columnIndex) => {
                    const columns = columnIndex + TABLE_MIN_COLUMNS;
                    const selected =
                      rows <= tableGridHover.rows && columns <= tableGridHover.columns;
                    return (
                      <button
                        aria-label={messages.tableGridSize(rows, columns)}
                        className="visual-markdown-editor__table-grid-cell"
                        data-selected={String(selected)}
                        key={`${rows}:${columns}`}
                        onClick={() =>
                          runCommand({ command: "resizeTable", rows, columns })
                        }
                        onMouseEnter={() => setTableGridHover({ rows, columns })}
                        role="gridcell"
                        type="button"
                      />
                    );
                  });
                })}
              </div>
            </div>
          )}
        </div>
      )}
      {previewTable && (
        <TablePreview
          table={previewTable}
          zh={locale === "zh-CN"}
          onClose={() => setPreviewTable(null)}
        />
      )}
      <VisualViewport length={value.length}>
        <div
          aria-label={messages.editorAriaLabel}
          className="visual-markdown-editor"
          data-code-line-numbers={String(showCodeLineNumbers)}
          data-code-wrap={String(codeWrap)}
          data-document-id={documentId}
          data-can-highlight={onHighlightSelection ? "true" : undefined}
          data-read-only={String(readOnly)}
          data-editor-locale={locale}
          onClickCapture={(event) => {
            const table = tableForPreview(event.target);
            if (!table) return;
            event.stopPropagation();
            event.preventDefault();
            setTablePanel(null);
            setPreviewTable(table);
          }}
          ref={scrollerRef}
        >
          {metadata && <DocumentProperties metadata={metadata} zh={locale === "zh-CN"} />}
          <div className="visual-markdown-editor__root" ref={editorRootRef} />
          {!readOnly && tableSelection && (
            <div className="visual-markdown-editor__table-rail" ref={tableRailRef}>
              <button
                type="button"
                className="visual-markdown-editor__table-toggle"
                aria-label={messages.tableTools}
                aria-expanded={!!tablePanel}
                title={
                  messages.tableTools +
                  " · " +
                  messages.tableGridSize(tableSelection.rows, tableSelection.columns) +
                  (locale === "zh-CN" ? "（含表头）" : " (incl. header)")
                }
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setTablePanel(tablePanel ? null : "tools")}
              >
                <svg
                  width="17"
                  height="17"
                  viewBox="0 0 20 20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  aria-hidden="true"
                >
                  <rect x="2" y="3" width="16" height="14" rx="2" />
                  <path d="M2 8h16M2 12.5h16M8 8v9" />
                </svg>
              </button>
            </div>
          )}
          {!readOnly && typingCompletion && showTypingHints && (
            <div
              aria-label={messages.codeFenceLanguages}
              className="visual-markdown-editor__typing-completion"
              data-testid="code-fence-completion"
              role="listbox"
              style={{ left: typingCompletion.left, top: typingCompletion.top }}
            >
              <div className="visual-markdown-editor__typing-options">
                {typingCompletion.suggestions.map((language, index) => (
                  <button
                    aria-selected={index === typingCompletion.selectedIndex}
                    className="visual-markdown-editor__typing-option"
                    data-selected={String(index === typingCompletion.selectedIndex)}
                    key={language.id}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      acceptFenceLanguage(language.id);
                    }}
                    role="option"
                    type="button"
                  >
                    <span aria-hidden="true">⌘</span>
                    {language.id}
                  </button>
                ))}
              </div>
              <div className="visual-markdown-editor__typing-keys">
                {messages.codeFenceKeys}
              </div>
            </div>
          )}
          {creationError && (
            <div className="visual-markdown-editor__error" role="alert">
              <strong>{messages.creationErrorTitle}</strong>
              <span>{creationError}</span>
            </div>
          )}
        </div>
      </VisualViewport>
      {readOnly && onReadingAction && (
        <ReadingSelection
          root={scrollerRef}
          zh={locale === "zh-CN"}
          canMark={!!onHighlightSelection}
          onAction={onReadingAction}
        />
      )}
    </div>
  );
}

export function VisualMarkdownEditor(props: VisualMarkdownEditorProps) {
  return (
    <VisualMarkdownEditorInstance
      {...props}
      key={`${props.instanceId ?? ""}:${props.editorKey ?? props.documentId}:${props.locale ?? "zh-CN"}:${String(props.showCodeLineNumbers ?? true)}:${String(props.codeWrap ?? false)}`}
    />
  );
}
