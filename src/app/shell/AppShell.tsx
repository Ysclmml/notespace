import { UnusedImages } from "../../features/image-actions/UnusedImages";
import {
  NoteImages,
  type ImageInventoryRequest,
} from "../../features/image-actions/NoteImages";
import { updateImages } from "../../features/image-actions/imageInventory";
import { VersionDialog } from "../../features/local-history/VersionDialog";
import { rememberPrevious } from "../../features/local-history/versions";
import {
  ImageCollection,
  type ImageChoice,
} from "../../features/image-actions/ImageCollection";
import { appendExcerpt } from "../../features/reading-marks/appendExcerpt";
import { searchDrafts } from "../../features/workspace-search/draftSearch";
import { restoreDialogFocus } from "./dialogFocus";
import { isActiveEditorSurface } from "../../features/editor/editorSurface";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";

import {
  loadMarks,
  saveMarks,
  MAX_MARKS,
  sectionMarks,
  sameMark,
  excerpt,
  collectExcerpts,
  sourceLink,
  type ReadingMark,
} from "../../features/reading-marks/marks";
import { MarksPanel } from "../../features/reading-marks/MarksPanel";
import { relativeLink } from "../../features/workspace/linkPaths";
import { visibleHeadingIndex } from "../../features/workspace/outlineFollow";
import { selectedText } from "../../features/reading-marks/visualHighlights";
import { useI18n } from "../i18n";
import { copyPlainText } from "../../features/editor/copyFeedback";
import { useAppSettings } from "../settings";
import { APP_VERSION } from "../version";
import {
  activateTab,
  activateEditorGroup,
  appStateReducer,
  closeTab as closeTabAction,
  createInitialAppState,
  createViewState,
  discardDocuments,
  editDocument,
  goNavigationBack,
  goNavigationForward,
  markDocumentSaved,
  markDocumentExternalChange,
  reloadDocument,
  keepTabOpen,
  moveTabToGroup,
  navigateToView,
  openInCurrent,
  openInNewTab,
  openPreviewTab,
  relocateDocument,
  selectActiveTab,
  selectActiveEditorGroup,
  selectCanNavigateBack,
  selectCanNavigateForward,
  selectCurrentSession,
  selectEditorGroups,
  selectNavigationDestination,
  selectTabGroupId,
  moveTabRight,
  updateView,
  type AppState,
  type AppStateAction,
  type OpenDocument,
  type Tab,
} from "../state";
import type { LinkDisposition } from "../../features/editor/linkTarget";
import type {
  EditorRevealRequest,
  MarkdownEditorProps,
} from "../../features/editor/MarkdownEditor";
import { normalizedSource, TabHistoryCache } from "../../features/editor/tabHistory";
import { VisualDocumentCache } from "../../features/editor/visualDocumentCache";
import { semanticPositionFromMarkdown } from "../../features/editor/semanticPosition";
import {
  markCopiedLinks,
  writeClipboardSelection,
} from "../../features/editor/copiedLinks";
import type {
  ClipboardImagePasteKind,
  EditorImageInsertRequest,
} from "../../features/editor/clipboardImage";
import { DocumentStatisticsStatus } from "./DocumentStatisticsStatus";
import { AboutDialog } from "../../features/about/AboutDialog";
import { HelpDialog } from "../../features/help/HelpDialog";
import {
  MobileAccessDialog,
  loadMobileAccessPort,
  parseMobileAccessPort,
  saveMobileAccessPort,
  type MobileAccessLabels,
  type MobileAccessServerInfo,
  type MobileAccessStatus,
} from "../../features/mobile-access";
import { UpdateDialog } from "../../features/update/UpdateDialog";
import { isAvailableUpdate, type AvailableUpdate } from "../../features/update/types";
import {
  loadSkippedUpdateVersion,
  saveSkippedUpdateVersion,
} from "../../features/update/updatePreferences";
import {
  RestoreNotice,
  type RestoreNoticeEntry,
} from "../../features/session-restore/RestoreNotice";
import { WorkspaceSearchPanel } from "../../features/workspace-search/WorkspaceSearchPanel";
import { WorkspaceSearchDialog } from "../../features/workspace-search/WorkspaceSearchDialog";
import { trimSearchHistory } from "../../features/workspace-search/searchHistory";
import { resolveSearchHit } from "../../features/workspace-search/resolveSearchHit";
import {
  createWorkspaceSearchViewState,
  type WorkspaceSearchMatch,
  type WorkspaceSearchRoot,
} from "../../features/workspace-search/types";
import { CodeFilePreview } from "../../features/code-preview/CodeFilePreview";
import { ExternalChangeBanner } from "../../features/external-changes/ExternalChangeBanner";
import { useFileSystemChanges } from "../../features/external-changes/useFileSystemChanges";
import {
  captureDocumentOwnership,
  referencedFilePaths,
  synchronizeDocuments,
} from "../../features/external-changes/synchronizeDocuments";
import { EditorGroupLayout } from "../../features/editor-groups/EditorGroupLayout";
import { EditorGroupTabs } from "../../features/editor-groups/EditorGroupTabs";
import {
  closingDirtyDocumentIds,
  tabsToClose,
  type PendingCloseRequest,
} from "../../features/editor-groups/tabClosing";
import {
  EditorContextMenu,
  useEditorContextMenu,
  useNativeContextMenuPolicy,
} from "../../features/context-menu";
import { localFileReferenceFromText } from "../../features/navigation/localFileReference";
import { imageReferenceFromLink } from "../../features/navigation/imageReference";
import { resolveWorkspaceLink } from "../../features/navigation/resolveWorkspaceLink";
import { sourcePositionAtLine } from "../../features/navigation/sourcePositionAtLine";
import { SettingsDialog } from "../../features/settings";
import { NoteName } from "../../features/workspace/NoteName";
import { ambiguousNoteNames } from "../../features/workspace/workspaceFileName";
import { NotebookShelf } from "../../features/workspace/NotebookShelf";
import { FavoritesPanel } from "../../features/favorites/FavoritesPanel";
import {
  favoriteLabels,
  isFavorite,
  loadFavorites,
  MAX_FAVORITES,
  normalizeFavorites,
  relocateFavorite,
  saveFavorites,
  toggleFavorite,
} from "../../features/favorites/favorites";
import { TemplateDialog } from "../../features/templates/TemplateDialog";
import { templateLabels, type DocumentTemplate } from "../../features/templates/templates";
import {
  formatShortcut,
  getPlatform,
  hasPlatformModifier,
  matchesShortcut,
} from "../../features/shortcuts/shortcuts";
import { ExportDialog, type ExportFormat } from "../../features/export/ExportDialog";
import { MoreActions, type MenuAction } from "./MoreActions";
import { exportErrorMessage } from "../../features/export/exportErrorMessage";
import { WorkspaceImageSettingsDialog } from "../../features/settings/WorkspaceImageSettingsDialog";
import {
  buildSessionSnapshot,
  MAX_SESSION_GROUPS,
  MAX_SESSION_TABS,
  loadSessionSnapshot,
  saveSessionSnapshot,
  reopenSessionSnapshot,
  restoredState,
} from "../../features/session-restore";
import { LayoutDialog } from "../../features/session-restore/LayoutDialog";
import { findOpenLayout, moveLayouts } from "../../features/session-restore/layouts";
import { mappedWorkspaceFiles } from "../../features/session-restore/relocation";
import { retainMissing } from "../../features/session-restore/mergeRecovery";
import { VisualViewer } from "../../features/viewer/VisualViewer";
import type { PreviewVisual } from "../../features/viewer/model";
import { checkLinks } from "../../features/workspace/checkLinks";
import { Backlinks } from "../../features/workspace/Backlinks";
import { Outline, type OutlineView } from "../../features/workspace/Outline";
import {
  quickCandidates,
  parentCaptions,
  type ClosedFile,
} from "../../features/workspace/quickCandidates";
import { QuickOpen, type QuickOpenCandidate } from "../../features/workspace/QuickOpen";
import {
  pathAfterRename,
  renamedHistory,
  renamedNodes,
  siblingPath,
} from "../../features/workspace/renameEntry";
import { WorkspaceTree, type TreeViewState } from "../../features/workspace/WorkspaceTree";
import {
  RenameLinksDialog,
  type RenamePrompt,
} from "../../features/workspace/RenameLinksDialog";
import {
  findBacklinks,
  planReferences,
  updateReferences,
  type ReferenceFile,
} from "../../features/workspace/renameReferences";
import {
  comparablePath,
  owningRoot,
  pathIsAtOrBelow,
  containingFolder,
  revealLocationKey,
} from "../../features/workspace/workspaceLocation";
import {
  activateRememberedWorkspace,
  defaultCover,
  setWorkspaceAppearance,
  emptyWorkspaceHistory,
  forgetOpenWorkspace,
  loadWorkspaceHistory,
  rememberFile,
  rememberWorkspace,
  saveWorkspaceHistory,
  getWorkspaceShowHidden,
  getWorkspaceTreeMode,
  setWorkspaceTreeMode,
  type TreeMode,
  setWorkspaceShowHidden,
  getWorkspaceImageDirectory,
  setWorkspaceImageDirectory,
  type WorkspaceHistoryState,
} from "../../features/workspace/workspaceHistory";
import {
  extractOutline,
  findMarkdownAnchorPosition,
} from "../../features/workspace/outlineModel";
import {
  createDesktopAdapter,
  type DesktopAdapter,
  type EditableDocumentResult,
  type LanShareStatus,
  type LocalFilePreview,
  type WorkspaceNode,
  type WorkspaceSelection,
} from "../../infrastructure/tauri/desktopAdapter";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  BookmarkIcon,
  CloseIcon,
  FolderIcon,
  ModeIcon,
  MenuIcon,
  MoreIcon,
  OutlineIcon,
  PanelLeftIcon,
  PlusIcon,
  QuickOpenIcon,
  SearchIcon,
  StarIcon,
  WorkspaceMark,
} from "./icons";
import { WorkspaceBadge, WorkspaceStyle } from "../../features/workspace/WorkspaceStyle";
import { FileGlyph } from "../../features/workspace/FileGlyph";
import { installControlHints } from "./controlHints";
import "./AppShell.css";

type SidebarMode = "files" | "outline" | "search" | "marks";

function hasImageReferenceDialog(): boolean {
  return Boolean(
    document.querySelector(
      '.image-reference-dialog[aria-modal="true"],.workspace-style[open]',
    ),
  );
}

interface PendingEditorReveal extends EditorRevealRequest {
  readonly documentId: string;
  readonly position: number;
}

interface DocumentOpenTarget {
  readonly onOpenError?: (message: string) => void;
  readonly groupId?: string;
  readonly sourceTabId?: string;
  readonly treePreview?: boolean;
  readonly keepOpen?: boolean;
  readonly markdownLink?: boolean;
  readonly searchColumn?: number;
  readonly searchHit?: WorkspaceSearchMatch;
  readonly highlightFrom?: number;
  readonly bookmark?: ReadingMark;
  readonly onHighlightResolved?: (found: boolean) => void;
  readonly restoreView?: Tab["current"]["view"];
}

interface LocalPreviewOverlay {
  readonly reference: string;
  readonly sourceGroupId: string;
  readonly left: number;
  readonly top: number;
  readonly preview?: LocalFilePreview;
  readonly loading: boolean;
  readonly error?: string;
}

interface OpenWorkspaceState {
  readonly selection: WorkspaceSelection;
  readonly nodes: readonly WorkspaceNode[];
}

interface SaveFailure {
  readonly documentId: string;
  readonly error: string;
}

interface ImagePasteFailure extends SaveFailure {
  readonly tabId: string;
}

interface AutoSaveSchedule {
  readonly text: string;
  readonly delayMs: number;
  readonly generation: number;
  readonly timer: number;
}

interface WorkspaceRestoreRun {
  readonly promise: Promise<readonly (OpenWorkspaceState | null)[]>;
}

interface PendingWorkspaceDelete {
  readonly owner: WorkspaceSelection;
  readonly node: WorkspaceNode;
  readonly affectedDocumentIds: readonly string[];
  readonly dirtyPaths: readonly string[];
}

type EditorModule = typeof import("../../features/editor/MarkdownEditor");
let loadedEditor: EditorModule | undefined;
let loadingEditor: Promise<EditorModule> | undefined;

function loadEditor() {
  // Restoring several groups can request the module in the same commit.
  return (loadingEditor ??= import("../../features/editor/MarkdownEditor").then(
    (module) => {
      loadedEditor = module;
      return module;
    },
  ));
}

// Load the heavy editor on demand. Render as soon as the module resolves,
// without waiting for a Suspense fallback's minimum display interval.
function MarkdownEditor(props: MarkdownEditorProps) {
  const [editor, setEditor] = useState(loadedEditor);
  const [failure, setFailure] = useState<Error | null>(null);
  const { t } = useI18n();
  useEffect(() => {
    if (editor) return;
    let active = true;
    void loadEditor().then(
      (module) => {
        if (active) setEditor(module);
      },
      (error: Error) => {
        if (active) setFailure(error);
      },
    );
    return () => {
      active = false;
    };
  }, [editor]);
  if (failure) throw failure;
  if (!editor)
    return (
      <div className="editor-loading" role="status">
        <span>{t("editor.loading")}</span>
      </div>
    );
  return <editor.MarkdownEditor {...props} />;
}

function fileName(path: string): string {
  const parts = path.replaceAll("\\", "/").split("/");
  return parts.at(-1) || path;
}

async function copyText(value: string, source?: string): Promise<void> {
  if (
    source &&
    typeof navigator.clipboard?.write === "function" &&
    typeof ClipboardItem === "function"
  ) {
    if (!(await writeClipboardSelection(value, markCopiedLinks(source, value))))
      throw new Error("Clipboard write failed");
    return;
  }
  await copyPlainText(value);
}

function isUntitledPath(path: string): boolean {
  return path.startsWith("untitled://");
}

function flattenMarkdown(nodes: readonly WorkspaceNode[]): WorkspaceNode[] {
  return nodes.flatMap((node) => [
    ...(node.kind === "markdown" || node.kind === "text" ? [node] : []),
    ...flattenMarkdown(node.children ?? []),
  ]);
}

function withoutWorkspaceEntry(
  nodes: readonly WorkspaceNode[],
  removedPath: string,
): readonly WorkspaceNode[] {
  const target = comparablePath(removedPath);
  return nodes.flatMap((node) => {
    if (comparablePath(node.path) === target) return [];
    if (!node.children) return [node];
    return [{ ...node, children: withoutWorkspaceEntry(node.children, removedPath) }];
  });
}

function tabHistoryEntries(tab: Tab) {
  return [tab.current, ...tab.back, ...tab.forward];
}

// Undo can match the previous disk text while a write is outstanding. Wait
// before deciding which files need consent, including mixed batch closes.
function pendingCleanWrites(
  state: AppState,
  ids: readonly string[],
  queues: ReadonlyMap<string, Promise<void>>,
) {
  const pending = new Set<Promise<void>>();
  if (queues.size)
    for (const id of ids) {
      const tab = state.tabs[id];
      if (!tab) continue;
      for (const { documentId } of tabHistoryEntries(tab)) {
        const write = queues.get(documentId);
        if (write && !state.sessions[documentId]?.dirty) pending.add(write);
      }
    }
  return [...pending];
}

function referencedDirtyDocumentIds(state: AppState): readonly string[] {
  const dirtyDocumentIds = new Set<string>();
  for (const tabId of state.tabOrder) {
    const tab = state.tabs[tabId];
    if (!tab) continue;
    for (const entry of tabHistoryEntries(tab)) {
      const session = state.sessions[entry.documentId];
      if (session?.dirty) dirtyDocumentIds.add(entry.documentId);
    }
  }
  return [...dirtyDocumentIds];
}

function tabDirtyDocumentIds(state: AppState, tab: Tab): readonly string[] {
  const dirtyDocumentIds = new Set<string>();
  for (const entry of tabHistoryEntries(tab)) {
    if (state.sessions[entry.documentId]?.dirty) {
      dirtyDocumentIds.add(entry.documentId);
    }
  }
  return [...dirtyDocumentIds];
}

function hasReferencedDirtyDocuments(state: AppState): boolean {
  return referencedDirtyDocumentIds(state).length > 0;
}

function referencedDocumentIds(state: AppState): Set<string> {
  const ids = new Set<string>();
  for (const tabId of state.tabOrder) {
    const tab = state.tabs[tabId];
    if (!tab) continue;
    for (const entry of tabHistoryEntries(tab)) ids.add(entry.documentId);
  }
  return ids;
}

function appendUniqueWorkspaces(
  current: readonly OpenWorkspaceState[],
  incoming: readonly OpenWorkspaceState[],
): readonly OpenWorkspaceState[] {
  const seen = new Set(current.map((item) => item.selection.path));
  const appended = [...current];
  for (const workspace of incoming) {
    if (seen.has(workspace.selection.path)) continue;
    seen.add(workspace.selection.path);
    appended.push(workspace);
  }
  return appended;
}

function readableError(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error && "message" in error) {
    return String(error.message);
  }
  return String(error);
}

function mobileAccessStartError(
  error: unknown,
  port: number,
  t: ReturnType<typeof useI18n>["t"],
): string {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String(error.code)
      : "";
  if (code === "lanSharePortInUse") {
    return t("mobileAccess.portInUse", { port });
  }
  if (code === "invalidLanSharePort") return t("mobileAccess.portInvalid");
  return t("mobileAccess.startFailed", { error: readableError(error) });
}

function clipboardImageError(error: unknown, t: ReturnType<typeof useI18n>["t"]): string {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String(error.code)
      : "";
  switch (code) {
    case "clipboardNoImage":
    case "clipboardUnavailable":
    case "imageDecodeFailed":
    case "imageTooLarge":
    case "imageDirectoryUnavailable":
    case "imageEncodeFailed":
    case "imagePreviewUnavailable":
    case "desktopOnly":
    case "io":
      return t(`imagePaste.${code}`);
    case "invalidImage":
      return t("imagePaste.imageDecodeFailed");
    case "invalidPath":
      return t("imagePaste.imageDirectoryUnavailable");
    case "documentNotSaved":
      return t("status.saveBeforeScreenshot");
    default:
      return readableError(error);
  }
}

function toOpenDocument(
  result: Extract<
    Awaited<ReturnType<DesktopAdapter["openDocument"]>>,
    { status: "editable" }
  >,
): OpenDocument {
  return {
    path: result.path,
    text: result.content,
    diskMtimeMs: 0,
    diskRevision: result.diskRevision,
    mode: result.mode,
    kind: result.documentKind,
    language: result.language,
  };
}

function Welcome({
  adapterKind,
  busy,
  onNewDocument,
  onOpenFile,
  onOpenWorkspace,
}: {
  readonly adapterKind: DesktopAdapter["kind"];
  readonly busy: boolean;
  readonly onNewDocument?: () => void;
  readonly onOpenFile: () => void;
  readonly onOpenWorkspace: () => void;
}) {
  const { t } = useI18n();
  const { settings } = useAppSettings();
  return (
    <section className="welcome" aria-labelledby="welcome-title">
      <h1 id="welcome-title">
        <WorkspaceMark mark={settings.notebookMark} />
        {t("app.name")}
      </h1>
      <div className="welcome__actions">
        <button disabled={busy} onClick={onOpenFile} type="button">
          <QuickOpenIcon />
          {t("menu.openFile")}
          <kbd aria-hidden="true">{formatShortcut("Mod+O")}</kbd>
        </button>
        <button disabled={busy} onClick={onOpenWorkspace} type="button">
          <FolderIcon />
          {busy
            ? t("welcome.opening")
            : adapterKind === "demo"
              ? t("welcome.openDemoWorkspace")
              : t("welcome.openWorkspace")}
          <kbd aria-hidden="true">{formatShortcut("Mod+Shift+O")}</kbd>
        </button>
        <button disabled={busy || !onNewDocument} onClick={onNewDocument} type="button">
          <PlusIcon />
          {t("menu.newMarkdown")}
          <kbd aria-hidden="true">{formatShortcut("Mod+N")}</kbd>
        </button>
      </div>
      {adapterKind === "demo" && (
        <p className="welcome__availability">{t("welcome.demoAvailability")}</p>
      )}
    </section>
  );
}

function trapConfirmationFocus(event: KeyboardEvent, button: HTMLButtonElement | null) {
  if (event.key !== "Tab") return;
  const dialog = button?.closest('[role="alertdialog"]');
  if (!dialog) return;
  const buttons = dialog.querySelectorAll<HTMLButtonElement>("button:not(:disabled)");
  const first = buttons[0];
  const last = buttons[buttons.length - 1];
  if (!first || !last) {
    event.preventDefault();
  } else if (!dialog.contains(document.activeElement)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  } else if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

function focusMenuItem(
  host: HTMLElement | null | undefined,
  direction: "first" | "last",
  relative = false,
) {
  if (!host) return;
  const buttons = Array.from(
    host.querySelectorAll<HTMLButtonElement>('[role="menu"] button:not(:disabled)'),
  ).filter(
    (button) =>
      !button.closest(
        ".menu-branch__items, .workspace-switcher__remove, .workspace-switcher__style",
      ),
  );
  const active = document.activeElement;
  const index = buttons.findIndex(
    (button) =>
      button === active ||
      active?.closest(".workspace-switcher__row")?.firstElementChild === button,
  );
  const forward = direction === "first";
  const target =
    relative && index >= 0
      ? buttons[(index + (forward ? 1 : -1) + buttons.length) % buttons.length]
      : buttons.at(forward ? 0 : -1);
  if (!target) return;
  target.focus({ preventScroll: true });
  const menu = target.closest<HTMLElement>('[role="menu"]');
  if (!menu) return;
  const frame = menu.getBoundingClientRect(),
    item = target.getBoundingClientRect();
  if (item.bottom > frame.bottom - 6) menu.scrollTop += item.bottom - frame.bottom + 6;
  else if (item.top < frame.top + 6) menu.scrollTop += item.top - frame.top - 6;
}

function UnsavedCloseDialog({
  dirtyPaths,
  kind,
  busy,
  error,
  onCancel,
  onConfirm,
  onDiscardOne,
  onSave,
}: {
  readonly dirtyPaths: readonly string[];
  readonly kind: "tab" | "tabs" | "window";
  readonly busy: boolean;
  readonly error: string | null;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
  readonly onDiscardOne: () => void;
  readonly onSave: (all: boolean) => void;
}) {
  const { t } = useI18n();
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const [reviewing, setReviewing] = useState(false);
  const single = !reviewing && dirtyPaths.length === 1;

  useEffect(() => {
    const returnFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    cancelButtonRef.current?.focus({ preventScroll: true });
    const handleKeyDown = (event: KeyboardEvent) => {
      trapConfirmationFocus(event, cancelButtonRef.current);
      if (event.key !== "Escape") return;
      event.preventDefault();
      onCancel();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      restoreDialogFocus(returnFocus);
    };
  }, [onCancel]);

  return (
    <div
      className="settings-dialog-layer"
      onMouseDown={(event) => {
        if (event.currentTarget === event.target) onCancel();
      }}
    >
      <section
        aria-label={t("closeConfirm.title")}
        aria-modal="true"
        className="settings-dialog confirmation-dialog"
        role="alertdialog"
      >
        <header className="settings-dialog__titlebar">
          <h2>{t("closeConfirm.title")}</h2>
        </header>
        <div className="confirmation-dialog__body">
          {single ? (
            <p className="confirmation-dialog__path" title={dirtyPaths[0]}>
              {fileName(dirtyPaths[0]!)}
            </p>
          ) : (
            <>
              <p style={{ margin: "0 0 14px", lineHeight: 1.6 }}>
                {t(
                  kind === "window"
                    ? "closeConfirm.windowMessage"
                    : kind === "tabs"
                      ? "closeConfirm.tabsMessage"
                      : "closeConfirm.tabMessage",
                  { count: dirtyPaths.length },
                )}
              </p>
              {reviewing && dirtyPaths[0] && (
                <p className="confirmation-dialog__path">
                  {t("closeConfirm.currentFile", { path: dirtyPaths[0] })}
                </p>
              )}
              <ul
                style={{
                  maxHeight: 180,
                  margin: 0,
                  overflow: "auto",
                  paddingLeft: 22,
                  color: "var(--ink-700)",
                }}
              >
                {dirtyPaths.map((path) => (
                  <li key={path} title={path}>
                    {fileName(path)}
                  </li>
                ))}
              </ul>
            </>
          )}
          {error && <p role="alert">{error}</p>}
        </div>
        <footer className="settings-dialog__footer confirmation-dialog__footer">
          <button
            className="settings-reset-button"
            disabled={busy}
            onClick={onCancel}
            ref={cancelButtonRef}
            type="button"
          >
            {t("common.cancel")}
          </button>
          <button
            className="secondary-button secondary-button--discard"
            disabled={busy}
            onClick={reviewing ? onDiscardOne : onConfirm}
            type="button"
          >
            {t(
              reviewing
                ? "closeConfirm.skipFile"
                : kind === "window"
                  ? "closeConfirm.discardWindow"
                  : kind === "tabs"
                    ? "closeConfirm.discardTabs"
                    : "closeConfirm.discardTab",
            )}
          </button>
          {!single && (
            <button
              className="secondary-button"
              disabled={busy || dirtyPaths.length === 0}
              onClick={() => (reviewing ? onSave(false) : setReviewing(true))}
              type="button"
            >
              {t(reviewing ? "closeConfirm.saveFile" : "closeConfirm.review")}
            </button>
          )}
          <button
            className="primary-button"
            disabled={busy}
            onClick={() => onSave(!single)}
            type="button"
          >
            {t(
              busy
                ? "closeConfirm.saving"
                : single
                  ? "closeConfirm.saveClose"
                  : "closeConfirm.saveAll",
            )}
          </button>
        </footer>
      </section>
    </div>
  );
}

function WorkspaceDeleteDialog({
  busy,
  pending,
  onCancel,
  onConfirm,
}: {
  readonly busy: boolean;
  readonly pending: PendingWorkspaceDelete;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}) {
  const { t } = useI18n();
  const cancelButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const returnFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    cancelButtonRef.current?.focus({ preventScroll: true });
    const handleKeyDown = (event: KeyboardEvent) => {
      trapConfirmationFocus(event, cancelButtonRef.current);
      if (event.key !== "Escape" || busy) return;
      event.preventDefault();
      onCancel();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      restoreDialogFocus(returnFocus);
    };
  }, [busy, onCancel]);

  return (
    <div
      className="settings-dialog-layer"
      onMouseDown={(event) => {
        if (!busy && event.currentTarget === event.target) onCancel();
      }}
    >
      <section
        aria-label={t("deleteConfirm.title", { name: pending.node.name })}
        aria-modal="true"
        className="settings-dialog confirmation-dialog"
        role="alertdialog"
      >
        <header className="settings-dialog__titlebar">
          <h2>{t("deleteConfirm.title", { name: pending.node.name })}</h2>
        </header>
        <div className="confirmation-dialog__body">
          <p className="confirmation-dialog__path">{pending.node.path}</p>
          <p>{t("deleteConfirm.message")}</p>
          {pending.dirtyPaths.length > 0 && (
            <p
              style={{
                margin: "14px 0 0",
                color: "var(--danger-600)",
                lineHeight: 1.6,
              }}
            >
              {t("deleteConfirm.dirtyMessage", {
                count: pending.dirtyPaths.length,
              })}
            </p>
          )}
        </div>
        <footer className="settings-dialog__footer confirmation-dialog__footer">
          <button
            className="settings-reset-button"
            disabled={busy}
            onClick={onCancel}
            ref={cancelButtonRef}
            type="button"
          >
            {t("common.cancel")}
          </button>
          <button
            className="primary-button confirmation-dialog__destructive"
            disabled={busy}
            onClick={onConfirm}
            type="button"
          >
            {t("deleteConfirm.moveToTrash")}
          </button>
        </footer>
      </section>
    </div>
  );
}

export function AppShell({
  adapter: providedAdapter,
}: { readonly adapter?: DesktopAdapter } = {}) {
  const { locale, t } = useI18n();
  const zh = locale === "zh-CN";
  const { settings, updateSettings } = useAppSettings();
  useEffect(() => installControlHints(locale), [locale]);
  const [readingMode, setReadingMode] = useState(false);
  const readingModeRef = useRef(false);

  const adapter = useMemo(
    () => providedAdapter ?? createDesktopAdapter(),
    [providedAdapter],
  );
  const [appState, dispatch] = useReducer(
    appStateReducer,
    undefined,
    createInitialAppState,
  );
  const appStateRef = useRef(appState);
  const [locks, setLocks] = useState<ReadonlySet<string>>(() => new Set());
  const locksRef = useRef(locks);
  const activeLocked = locks.has(selectActiveTab(appState)?.id ?? "");
  const { contextMenu, onContextMenu, onPointerDownCapture, closeContextMenu } =
    useEditorContextMenu({ readOnly: readingMode || activeLocked });
  useLayoutEffect(() => {
    if (!locks.size || [...locks].every((id) => appState.tabs[id])) return;
    locksRef.current = new Set([...locks].filter((id) => appState.tabs[id]));
    setLocks(locksRef.current);
  }, [appState.tabs, locks]);
  const [tabHistory] = useState(() => new TabHistoryCache());
  const [visualDocumentCache] = useState(() => new VisualDocumentCache());
  useLayoutEffect(() => {
    visualDocumentCache.retain(appState.sessions);
  }, [appState.sessions, visualDocumentCache]);
  const startupBehaviorRef = useRef(settings.startupBehavior);
  const startupUpdateCheckEnabledRef = useRef(settings.checkUpdatesOnStartup);
  const [initialSnapshot] = useState(() =>
    adapter.kind === "tauri" ? loadSessionSnapshot() : null,
  );
  const restoreCancelledRef = useRef(false);
  const [sessionRestored, setSessionRestored] = useState(
    adapter.kind !== "tauri" || settings.startupBehavior === "empty" || !initialSnapshot,
  );
  const [workspaceRestored, setWorkspaceRestored] = useState(adapter.kind !== "tauri");
  const [restoreIssues, setRestoreIssues] = useState<readonly RestoreNoticeEntry[]>([]);
  const [restoreDismissed, setRestoreDismissed] = useState(false);
  const unresolvedRef = useRef<readonly RestoreNoticeEntry[]>([]);
  const recoveryRequest = useRef(0);
  useLayoutEffect(() => {
    unresolvedRef.current = restoreIssues;
  }, [restoreIssues]);
  useEffect(
    () => () => {
      recoveryRequest.current++;
    },
    [],
  );
  const [restorePending, setRestorePending] = useState<readonly string[]>([]);
  const restorePendingRef = useRef(false);
  const [layoutsOpen, setLayoutsOpen] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [versionWarning, setVersionWarning] = useState(false);
  const [cleanupRoot, setCleanupRoot] = useState<string>();
  const pendingImageWrites = useRef(0);
  const [inventory, setInventory] = useState<ImageInventoryRequest | null>(null);
  const [imageChoice, setImageChoice] = useState<ImageChoice | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportFormat, setExportFormat] = useState<ExportFormat | null>(null);
  const [exportFailure, setExportFailure] = useState<{
    readonly documentId: string;
    readonly error: string;
  } | null>(null);
  const exportingRef = useRef(false);
  const tabCounter = useRef(1);
  const groupCounter = useRef(1);
  const documentOpenRequestsRef = useRef(new Map<string, number>());
  const workspaceVisibilityRequestsRef = useRef(new Map<string, number>());
  // During a burst the tab and its navigation state change immediately. Avoid
  // constructing thousands of nodes for intermediate long visual documents.
  const lastTabSwitch = useRef({ groupId: "", at: -Infinity });
  const tabBurstMs = 80;
  const [pendingTab, setPendingTab] = useState<string | null>(null);
  const scheduleTabView = useCallback((state: AppState, groupId: string, tabId: string) => {
    const now = performance.now();
    const last = lastTabSwitch.current;
    const destination = state.tabs[tabId]?.current;
    const document = destination && state.sessions[destination.documentId];
    // Don't delay a switch for another full interval after the previous
    // activation has already had time to settle. This used to alternate
    // direct and delayed mounts when each long view took 100–150 ms.
    const rapid = last.groupId === groupId && now - last.at < tabBurstMs;
    const heavy =
      destination?.view.editorMode === "visual" &&
      document?.kind === "markdown" &&
      document.mode === "normal" &&
      document.text.length >= 24000;
    setPendingTab(rapid && heavy ? tabId : null);
    lastTabSwitch.current = { groupId, at: now };
  }, []);
  useEffect(() => {
    if (!pendingTab) return;
    const timer = window.setTimeout(() => setPendingTab(null), tabBurstMs);
    return () => window.clearTimeout(timer);
  }, [pendingTab]);
  const [draggedTabId, setDraggedTabId] = useState<string | null>(null);
  const untitledCounter = useRef(1);
  const [workspaces, setWorkspaces] = useState<readonly OpenWorkspaceState[]>([]);
  const [workspaceHistory, setWorkspaceHistory] = useState<WorkspaceHistoryState>(() => {
    const history =
      adapter.kind === "tauri" ? loadWorkspaceHistory() : emptyWorkspaceHistory;
    if (settings.startupBehavior === "empty")
      return {
        ...history,
        openWorkspaces: [],
        activeWorkspacePath: null,
      };
    if (!initialSnapshot) return history;
    return {
      ...history,
      openWorkspaces: initialSnapshot.workspacePaths.map(
        (path) =>
          history.openWorkspaces.find((item) => item.path === path) ??
          history.recentWorkspaces.find((item) => item.path === path) ?? {
            path,
            name: fileName(path),
            lastOpenedAt: 0,
          },
      ),
      activeWorkspacePath: initialSnapshot.activeWorkspacePath,
    };
  });
  const workspaceHistoryRef = useRef(workspaceHistory);
  const listWorkspaceFiles = useCallback(
    (path: string) => {
      const history = workspaceHistoryRef.current;
      const hidden = getWorkspaceShowHidden(history, path);
      if (getWorkspaceTreeMode(history, path) === "all")
        return adapter.listWorkspace(path, hidden, true);
      return hidden ? adapter.listWorkspace(path, true) : adapter.listWorkspace(path);
    },
    [adapter],
  );
  const refreshWorkspaceFiles = useCallback(
    async (path: string) => {
      const visibilityRequest = (workspaceVisibilityRequestsRef.current.get(path) ?? 0) + 1;
      workspaceVisibilityRequestsRef.current.set(path, visibilityRequest);
      const nodes = await listWorkspaceFiles(path);
      setWorkspaces((current) => {
        if ((workspaceVisibilityRequestsRef.current.get(path) ?? 0) !== visibilityRequest)
          return current;
        return current.map((item) =>
          item.selection.path === path ? { ...item, nodes } : item,
        );
      });
    },
    [listWorkspaceFiles],
  );
  const workspacesRef = useRef(workspaces);
  const workspaceRestoreRunRef = useRef<WorkspaceRestoreRun | null>(null);
  const restorationReadyRef = useRef(false);
  useLayoutEffect(() => {
    workspaceHistoryRef.current = workspaceHistory;
    workspacesRef.current = workspaces;
    restorationReadyRef.current = sessionRestored && workspaceRestored;
    // A fast workspace listing may settle while document inspection is still
    // in progress. Retain its result until React has installed the live tree.
    if (workspaceRestored) workspaceRestoreRunRef.current = null;
  }, [workspaceHistory, workspaces, sessionRestored, workspaceRestored]);
  const workspaceTrigger = useRef<HTMLButtonElement>(null);
  const workspaceFocus = useRef<"first" | "last" | null>(null);
  const [styleTarget, setStyleTarget] = useState<WorkspaceSelection | null>(null);
  const [workspaceMenuVisible, setWorkspaceMenuVisible] = useState(false);
  const restoredWorkspacesRef = useRef(false);
  const closedWorkspaceRestorePathsRef = useRef(new Set<string>());
  const initialWorkspaceRestoreCandidatesRef = useRef(workspaceHistory.openWorkspaces);
  const translateRef = useRef(t);
  const activeEditorHost = useRef<HTMLDivElement>(null);
  const [treeViews] = useState(() => new Map<string, TreeViewState>());
  const [outlineViews] = useState(() => new Map<string, OutlineView>());
  const fileScroll = useRef<{ top: number; path?: string }>({ top: 0 });
  const sidebarBody = useRef<HTMLDivElement>(null);
  useEffect(() => {
    for (const key of treeViews.keys())
      if (!workspaces.some((w) => w.selection.path === key)) treeViews.delete(key);
    if (!workspaces.length) fileScroll.current = { top: 0 };
  }, [treeViews, workspaces]);
  useEffect(() => {
    for (const key of outlineViews.keys())
      if (!appStateRef.current.tabs[key]) outlineViews.delete(key);
  }, [outlineViews, appState.tabOrder]);
  const [sidebarMode, setSidebarMode] = useState<SidebarMode>("files");
  const workspaceContextRequestId = useRef(0);
  const [workspaceContextRequest, setWorkspaceContextRequest] = useState<{
    rootPath: string;
    x: number;
    y: number;
    id: number;
  } | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const previousFocusModeRef = useRef(false);
  useLayoutEffect(() => {
    if (previousFocusModeRef.current === focusMode) return;
    previousFocusModeRef.current = focusMode;
    const panel = document.querySelector<HTMLElement>(
      '.editor-tab-panel[data-focused="true"]',
    );
    // Keep the mounted editor/selection. Only move focus away from hidden chrome.
    if (panel?.contains(document.activeElement)) return;
    const target =
      panel?.querySelector<HTMLElement>(".ProseMirror, .cm-content, textarea, button") ??
      document.querySelector<HTMLElement>(
        focusMode ? ".focus-mode-exit" : ".shell-toolbar button",
      );
    target?.focus({ preventScroll: true });
  }, [focusMode]);
  const [templateVisible, setTemplateVisible] = useState(false);
  const [checkingLinks, setCheckingLinks] = useState(false);
  const [backlinkPath, setBacklinkPath] = useState<string | null>(null);
  const [workspaceSearchVisible, setWorkspaceSearchVisible] = useState(false);
  const [workspaceSearchViewState, setWorkspaceSearchViewState] = useState(
    createWorkspaceSearchViewState,
  );
  useEffect(() => {
    trimSearchHistory(settings.searchHistoryLimit);
  }, [settings.searchHistoryLimit]);
  const [helpTopic, setHelpTopic] = useState<"start" | "shortcuts" | null>(null);
  const helpVisible = helpTopic !== null;
  const mobileAccessAvailable = Boolean(
    adapter.getLanShareStatus && adapter.startLanShare && adapter.stopLanShare,
  );
  const [mobileAccessVisible, setMobileAccessVisible] = useState(false);
  const [mobileAccessStatus, setMobileAccessStatus] =
    useState<MobileAccessStatus>("stopped");
  const [mobileAccessSelection, setMobileAccessSelection] = useState<readonly string[]>([]);
  const [mobileAccessPort, setMobileAccessPort] = useState(() =>
    String(loadMobileAccessPort()),
  );
  const [mobileAccessServerInfo, setMobileAccessServerInfo] =
    useState<MobileAccessServerInfo | null>(null);
  const [mobileAccessError, setMobileAccessError] = useState<string | null>(null);
  const mobileAccessOperationRef = useRef(0);
  const mobileAccessTransitionRef = useRef<"start" | "stop" | null>(null);
  const mobileAccessAutoStopAttemptRef = useRef(false);
  const moreActionsButtonRef = useRef<HTMLButtonElement>(null);
  const mobileAccessLabels = useMemo<MobileAccessLabels>(
    () => ({
      title: t("mobileAccess.title"),
      description: t("mobileAccess.description"),
      close: t("common.close"),
      statusTitle: t("mobileAccess.statusTitle"),
      status: {
        stopped: t("mobileAccess.statusStopped"),
        starting: t("mobileAccess.statusStarting"),
        running: t("mobileAccess.statusRunning"),
        stopping: t("mobileAccess.statusStopping"),
        failed: t("mobileAccess.statusFailed"),
      },
      workspacesTitle: t("mobileAccess.workspacesTitle"),
      workspacesDescription: t("mobileAccess.workspacesDescription"),
      noWorkspaces: t("mobileAccess.noWorkspaces"),
      selectionLocked: t("mobileAccess.selectionLocked"),
      portDescription: t("mobileAccess.portDescription"),
      portInvalid: t("mobileAccess.portInvalid"),
      start: t("mobileAccess.start"),
      stop: t("mobileAccess.stop"),
      serviceTitle: t("mobileAccess.serviceTitle"),
      addressTitle: t("mobileAccess.addressTitle"),
      addressUnavailable: t("mobileAccess.addressUnavailable"),
      portTitle: t("mobileAccess.portTitle"),
      discoveryTitle: t("mobileAccess.discoveryTitle"),
      discovery: {
        starting: t("mobileAccess.discoveryStarting"),
        active: t("mobileAccess.discoveryActive"),
        unavailable: t("mobileAccess.discoveryUnavailable"),
      },
      activeRequestsTitle: t("mobileAccess.activeRequestsTitle"),
      activeRequestCount: (count) => t("mobileAccess.activeRequestCount", { count }),
      copyAddress: t("mobileAccess.copyAddress"),
      copyingAddress: t("mobileAccess.copyingAddress"),
      copiedAddress: t("mobileAccess.copiedAddress"),
      copyFailed: t("mobileAccess.copyFailed"),
      refresh: t("mobileAccess.refresh"),
      refreshing: t("mobileAccess.refreshing"),
    }),
    [t],
  );
  const [favorites, setFavorites] = useState<readonly string[]>(() =>
    adapter.kind === "tauri" ? loadFavorites() : [],
  );
  const favoriteCopy = favoriteLabels[locale];
  const templateCopy = templateLabels[locale];
  const inspectFavoritePaths = useMemo(
    () => adapter.inspectDocuments?.bind(adapter),
    [adapter],
  );
  const templateLibrary = useMemo(() => {
    if (
      !adapter.listDocumentTemplates ||
      !adapter.readDocumentTemplate ||
      !adapter.saveDocumentTemplate
    )
      return undefined;
    return {
      list: adapter.listDocumentTemplates.bind(adapter),
      read: adapter.readDocumentTemplate.bind(adapter),
      save: adapter.saveDocumentTemplate.bind(adapter),
      openDirectory: adapter.revealInFileManager.bind(adapter),
    };
  }, [adapter]);
  const focusLabel = locale === "zh-CN" ? "专注模式" : "Focus mode";
  const exitFocusLabel = locale === "zh-CN" ? "退出专注模式" : "Exit focus mode";
  const [busy, setBusy] = useState(false);
  const [localizedStatus, setStatus] = useReducer(
    (
      _current: { locale: string; message: string; failed: boolean },
      update: string | { error: string },
    ) => ({
      locale,
      message: typeof update === "string" ? update : update.error,
      failed: typeof update !== "string",
    }),
    { locale, message: t("status.ready"), failed: false },
  );
  const status =
    localizedStatus.locale === locale ? localizedStatus.message : t("status.ready");
  const toggleFileFavorite = useCallback(
    (path: string) => {
      if (isUntitledPath(path)) return;
      if (favorites.length >= MAX_FAVORITES && !isFavorite(favorites, path)) {
        setStatus(favoriteCopy.limit);
        return;
      }
      setFavorites((current) => toggleFavorite(current, path, adapter.kind === "demo"));
    },
    [adapter.kind, favoriteCopy.limit, favorites],
  );
  const [saveFailure, setSaveFailure] = useState<SaveFailure | null>(null);
  const [imagePasteFailure, setImagePasteFailure] = useState<ImagePasteFailure | null>(
    null,
  );
  const [quickOpenVisible, setQuickOpenVisible] = useState(false);
  const [quickOpenQuery, setQuickOpenQuery] = useState("");
  const [staleBookmark, setStaleBookmark] = useState<ReadingMark>();
  const [marks, setMarks] = useState<ReadingMark[]>(() =>
    adapter.kind === "tauri" ? loadMarks() : [],
  );
  const marksByPath = useMemo(() => {
    const groups = new Map<string, ReadingMark[]>();
    for (const m of marks) {
      const group = groups.get(m.path) ?? [];
      group.push(m);
      groups.set(m.path, group);
    }
    return groups;
  }, [marks]);
  const lastStoredMarks = useRef(marks);
  useEffect(() => {
    if (adapter.kind === "tauri" && marks !== lastStoredMarks.current) {
      if (saveMarks(marks)) lastStoredMarks.current = marks;
      else
        setStatus({
          error:
            locale === "zh-CN" ? "书签未能保存到本机" : "Could not save bookmarks locally",
        });
    }
  }, [adapter.kind, marks, locale]);
  const closedFiles = useRef<ClosedFile[]>([]);
  const [hasClosedFiles, setHasClosedFiles] = useState(false);
  const [quickScope, setQuickScope] = useState<string>();
  const [tabsOnly, setTabsOnly] = useState(false);
  const [tabQuery, setTabQuery] = useState("");
  const openTabsList = () => {
    setTabsOnly(true);
    setTabQuery("");
    setQuickScope(undefined);
    setQuickOpenVisible(true);
  };
  const openGlobalQuick = useCallback(() => {
    setTabsOnly(false);
    setQuickScope(undefined);
    setQuickOpenVisible(true);
  }, []);
  const [visual, setVisual] = useState<PreviewVisual | null>(null);
  const [settingsPage, setSettingsPage] = useState<
    "default" | "reading" | "general" | "save" | "images" | null
  >(null);
  const settingsVisible = settingsPage !== null;
  const [aboutVisible, setAboutVisible] = useState(false);
  const [availableUpdate, setAvailableUpdate] = useState<AvailableUpdate | null>(null);
  const [updatePromptReady, setUpdatePromptReady] = useState(false);
  const startupUpdateCheckRef = useRef<{
    readonly adapter: DesktopAdapter;
    readonly promise: Promise<import("../../features/update/types").UpdateCheckResult>;
  } | null>(null);
  const [imageSettingsWorkspace, setImageSettingsWorkspace] =
    useState<WorkspaceSelection | null>(null);
  const [imageInsertRequests, setImageInsertRequests] = useState<
    Readonly<Record<string, EditorImageInsertRequest>>
  >({});
  const imagePasteCounterRef = useRef(0);
  const imagePasteRequestsRef = useRef(new Map<string, number>());
  const imageSaveAsPendingRef = useRef(false);
  const imagePasteMountedRef = useRef(true);
  const validImageInsertEntries = Object.entries(imageInsertRequests).filter(
    ([tabId, request]) => {
      const tab = appState.tabs[tabId];
      const session = appState.sessions[request.documentId];
      return (
        tab?.current.documentId === request.documentId &&
        (session?.mode === "sourceOnly" ? "source" : tab.current.view.editorMode) ===
          request.editorMode &&
        session?.text === request.expectedText
      );
    },
  );
  if (validImageInsertEntries.length !== Object.keys(imageInsertRequests).length) {
    // Drop stale requests before committing a different editor surface. Returning
    // to an earlier mode or document must not resurrect a cancelled insertion.
    setImageInsertRequests(Object.fromEntries(validImageInsertEntries));
  }
  useEffect(() => {
    const requests = imagePasteRequestsRef.current;
    imagePasteMountedRef.current = true;
    return () => {
      imagePasteMountedRef.current = false;
      requests.clear();
    };
  }, []);
  const [moreMenuVisible, setMoreMenuVisible] = useState(false);
  const moreFocus = useRef<"first" | "last" | null>(null);
  useLayoutEffect(() => {
    if (moreMenuVisible && moreFocus.current)
      focusMenuItem(moreActionsButtonRef.current?.parentElement, moreFocus.current);
    moreFocus.current = null;
  }, [moreMenuVisible]);
  const [pendingCloseRequest, setPendingCloseRequest] =
    useState<PendingCloseRequest | null>(null);
  const [closeSaveBusy, setCloseSaveBusy] = useState(false);
  const [closeSaveError, setCloseSaveError] = useState<string | null>(null);
  const closeSaveRunningRef = useRef(false);
  const [pendingWorkspaceDelete, setPendingWorkspaceDelete] =
    useState<PendingWorkspaceDelete | null>(null);

  useEffect(() => {
    if (!startupUpdateCheckEnabledRef.current || !adapter.checkForUpdate) return undefined;
    let active = true;
    if (startupUpdateCheckRef.current?.adapter !== adapter) {
      startupUpdateCheckRef.current = {
        adapter,
        promise: adapter.checkForUpdate(),
      };
    }
    void startupUpdateCheckRef.current.promise
      .then((result) => {
        if (
          active &&
          isAvailableUpdate(result) &&
          loadSkippedUpdateVersion() !== result.latestVersion
        ) {
          setUpdatePromptReady(false);
          setAvailableUpdate(result);
        }
      })
      .catch(() => {
        // Startup checks are intentionally quiet. About offers an explicit retry.
      });
    return () => {
      active = false;
    };
  }, [adapter]);

  useEffect(() => {
    if (!availableUpdate) return undefined;
    let active = true;
    const refresh = () => {
      if (!active) return;
      setUpdatePromptReady(
        !document.querySelector('[aria-modal="true"]:not(.update-dialog)'),
      );
    };
    queueMicrotask(refresh);
    const observer = new MutationObserver(refresh);
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["aria-modal"],
    });
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [availableUpdate]);

  useNativeContextMenuPolicy(
    Boolean(
      pendingCloseRequest ||
      pendingWorkspaceDelete ||
      imageSettingsWorkspace ||
      aboutVisible ||
      helpVisible ||
      mobileAccessVisible ||
      availableUpdate,
    ),
  );
  const [localPreview, setLocalPreview] = useState<LocalPreviewOverlay | null>(null);
  const [codeTargetLines, setCodeTargetLines] = useState<Readonly<Record<string, number>>>(
    {},
  );
  const localPreviewTimerRef = useRef<number | null>(null);
  const localPreviewRequestRef = useRef(0);
  const sidePreviewRequestRef = useRef(0);
  const clearLocalPreviewTimer = useCallback(() => {
    if (localPreviewTimerRef.current !== null) {
      window.clearTimeout(localPreviewTimerRef.current);
      localPreviewTimerRef.current = null;
    }
  }, []);
  const closeLocalPreview = useCallback(() => {
    clearLocalPreviewTimer();
    localPreviewRequestRef.current += 1;
    setLocalPreview(null);
  }, [clearLocalPreviewTimer]);
  const openAbout = useCallback(() => {
    setMoreMenuVisible(false);
    setWorkspaceMenuVisible(false);
    setQuickOpenVisible(false);
    setSettingsPage(null);
    closeContextMenu();
    closeLocalPreview();
    setAboutVisible(true);
  }, [closeContextMenu, closeLocalPreview]);
  const openHelp = useCallback(
    (topic: "start" | "shortcuts" = "start") => {
      setMoreMenuVisible(false);
      setWorkspaceMenuVisible(false);
      setQuickOpenVisible(false);
      setWorkspaceSearchVisible(false);
      setSettingsPage(null);
      closeContextMenu();
      closeLocalPreview();
      setHelpTopic(topic);
    },
    [closeContextMenu, closeLocalPreview],
  );
  const updateMobileAccessPort = useCallback((port: string) => {
    setMobileAccessPort(port);
    const parsed = parseMobileAccessPort(port);
    if (parsed !== null) saveMobileAccessPort(parsed);
  }, []);
  const applyMobileAccessResult = useCallback(
    (result: LanShareStatus) => {
      setMobileAccessError(null);
      setMobileAccessStatus(result.status === "running" ? "running" : "stopped");
      setMobileAccessServerInfo(
        result.status === "running"
          ? {
              addresses: result.addresses,
              port: result.port,
              discoveryStatus: result.discoveryStatus,
              activeRequestCount: result.activeRequestCount,
            }
          : null,
      );
      if (result.status === "running") {
        setMobileAccessSelection(result.sharedWorkspacePaths);
        if (result.port !== null) updateMobileAccessPort(String(result.port));
      }
    },
    [updateMobileAccessPort],
  );
  const refreshMobileAccess = useCallback(async () => {
    if (!adapter.getLanShareStatus || mobileAccessTransitionRef.current) return;
    const operation = ++mobileAccessOperationRef.current;
    try {
      const result = await adapter.getLanShareStatus();
      if (operation !== mobileAccessOperationRef.current) return;
      applyMobileAccessResult(result);
    } catch (error) {
      if (operation !== mobileAccessOperationRef.current) return;
      setMobileAccessStatus((current) => (current === "running" ? current : "failed"));
      setMobileAccessError(
        t("mobileAccess.refreshFailed", { error: readableError(error) }),
      );
      throw error;
    }
  }, [adapter, applyMobileAccessResult, t]);
  const openMobileAccess = useCallback(() => {
    if (!mobileAccessAvailable) return;
    setMoreMenuVisible(false);
    setWorkspaceMenuVisible(false);
    setQuickOpenVisible(false);
    setWorkspaceSearchVisible(false);
    setSettingsPage(null);
    setHelpTopic(null);
    setAboutVisible(false);
    closeContextMenu();
    closeLocalPreview();
    const openPaths = workspacesRef.current.map(({ selection }) => selection.path);
    setMobileAccessPort((current) =>
      parseMobileAccessPort(current) === null ? String(loadMobileAccessPort()) : current,
    );
    setMobileAccessSelection((current) => {
      const available = new Set(openPaths);
      const retained = current.filter((path) => available.has(path));
      return retained.length > 0 ? retained : openPaths;
    });
    setMobileAccessVisible(true);
    void refreshMobileAccess().catch(() => undefined);
  }, [closeContextMenu, closeLocalPreview, mobileAccessAvailable, refreshMobileAccess]);
  const startMobileAccess = useCallback(
    async (port: number) => {
      if (!adapter.startLanShare || mobileAccessTransitionRef.current) return;
      const selected = new Set(mobileAccessSelection);
      const shared = workspacesRef.current
        .map(({ selection }) => selection)
        .filter(({ path }) => selected.has(path));
      if (shared.length === 0) return;
      const operation = ++mobileAccessOperationRef.current;
      mobileAccessTransitionRef.current = "start";
      setMobileAccessError(null);
      setMobileAccessStatus("starting");
      setMobileAccessServerInfo({
        addresses: [],
        port: null,
        discoveryStatus: "starting",
        activeRequestCount: 0,
      });
      try {
        const result = await adapter.startLanShare(shared, port);
        if (operation !== mobileAccessOperationRef.current) return;
        applyMobileAccessResult(result);
      } catch (error) {
        if (operation !== mobileAccessOperationRef.current) return;
        const message = mobileAccessStartError(error, port, t);
        setMobileAccessStatus("failed");
        setMobileAccessServerInfo(null);
        setMobileAccessError(message);
        if (adapter.getLanShareStatus) {
          try {
            const result = await adapter.getLanShareStatus();
            if (operation !== mobileAccessOperationRef.current) return;
            applyMobileAccessResult(result);
            setMobileAccessError(message);
          } catch {
            // Keep the actionable start error and allow another explicit attempt.
          }
        }
      } finally {
        if (mobileAccessTransitionRef.current === "start") {
          mobileAccessTransitionRef.current = null;
        }
      }
    },
    [adapter, applyMobileAccessResult, mobileAccessSelection, t],
  );
  const stopMobileAccess = useCallback(async () => {
    if (!adapter.stopLanShare || mobileAccessTransitionRef.current) return;
    const operation = ++mobileAccessOperationRef.current;
    mobileAccessTransitionRef.current = "stop";
    setMobileAccessError(null);
    setMobileAccessStatus("stopping");
    try {
      const result = await adapter.stopLanShare();
      if (operation !== mobileAccessOperationRef.current) return;
      applyMobileAccessResult(result);
    } catch (error) {
      if (operation !== mobileAccessOperationRef.current) return;
      const message = t("mobileAccess.stopFailed", { error: readableError(error) });
      setMobileAccessStatus("running");
      setMobileAccessError(message);
      if (adapter.getLanShareStatus) {
        try {
          const result = await adapter.getLanShareStatus();
          if (operation !== mobileAccessOperationRef.current) return;
          applyMobileAccessResult(result);
          setMobileAccessError(message);
        } catch {
          // Keep the last known running state so Stop remains directly retryable.
        }
      }
    } finally {
      if (mobileAccessTransitionRef.current === "stop") {
        mobileAccessTransitionRef.current = null;
      }
    }
  }, [adapter, applyMobileAccessResult, t]);
  const closeMobileAccess = useCallback(() => {
    setMobileAccessVisible(false);
    moreActionsButtonRef.current?.focus();
  }, []);

  useEffect(() => {
    if (mobileAccessStatus === "stopped") {
      mobileAccessAutoStopAttemptRef.current = false;
      return;
    }
    if (mobileAccessStatus !== "running") return;
    const openPaths = new Set(workspaces.map(({ selection }) => selection.path));
    if (mobileAccessSelection.every((path) => openPaths.has(path))) {
      mobileAccessAutoStopAttemptRef.current = false;
      return;
    }
    if (mobileAccessAutoStopAttemptRef.current) return;
    mobileAccessAutoStopAttemptRef.current = true;
    void stopMobileAccess().catch(() => undefined);
  }, [mobileAccessSelection, mobileAccessStatus, stopMobileAccess, workspaces]);
  const [findRequests, setFindRequests] = useState<Readonly<Record<string, number>>>({});
  const findRequestCounter = useRef(1);
  const findInActivePage = useCallback(() => {
    if (
      settingsVisible ||
      aboutVisible ||
      helpVisible ||
      mobileAccessVisible ||
      imageSettingsWorkspace ||
      quickOpenVisible ||
      visual ||
      pendingCloseRequest ||
      pendingWorkspaceDelete
    )
      return;
    const tabId = appStateRef.current.activeTabId;
    if (tabId) {
      const request = findRequestCounter.current++;
      setFindRequests((current) => ({ ...current, [tabId]: request }));
    }
  }, [
    settingsVisible,
    aboutVisible,
    helpVisible,
    mobileAccessVisible,
    imageSettingsWorkspace,
    quickOpenVisible,
    visual,
    pendingCloseRequest,
    pendingWorkspaceDelete,
  ]);
  const consumeFindRequest = useCallback((tabId: string, request: number) => {
    setFindRequests((current) =>
      current[tabId] === request ? { ...current, [tabId]: 0 } : current,
    );
  }, []);
  const [editorReveals, setEditorReveals] = useState<
    Readonly<Record<string, PendingEditorReveal>>
  >({});
  const revealCounter = useRef(1);
  // WebKit sends input events containing the marked (uncommitted) text.
  // Preserve live editing, but keep it off disk until composition has ended.
  const composingEditors = useRef(new Map<string, HTMLElement>());
  const autoSaveTimersRef = useRef(new Map<string, AutoSaveSchedule>());
  const autoSaveGenerationsRef = useRef(new Map<string, number>());
  const renameInFlight = useRef(false);
  const [renamePrompt, setRenamePrompt] = useState<RenamePrompt | null>(null);
  const renameGeneration = useRef(0);
  const saveQueuesRef = useRef(new Map<string, Promise<void>>());
  const nativeCloseCommittedRef = useRef(false);
  const confirmationPendingRef = useRef(false);

  useLayoutEffect(() => {
    confirmationPendingRef.current = Boolean(
      layoutsOpen ||
      versionsOpen ||
      cleanupRoot ||
      inventory ||
      imageChoice ||
      renamePrompt ||
      pendingCloseRequest ||
      pendingWorkspaceDelete ||
      imageSettingsWorkspace ||
      aboutVisible ||
      helpVisible ||
      mobileAccessVisible ||
      availableUpdate,
    );
  }, [
    layoutsOpen,
    versionsOpen,
    cleanupRoot,
    inventory,
    imageChoice,
    renamePrompt,
    pendingCloseRequest,
    pendingWorkspaceDelete,
    imageSettingsWorkspace,
    aboutVisible,
    helpVisible,
    mobileAccessVisible,
    availableUpdate,
  ]);

  useLayoutEffect(() => {
    appStateRef.current = appState;
  }, [appState]);
  useLayoutEffect(() => {
    tabHistory.retain(appStateRef.current);
  }, [appState.sessions, appState.tabOrder, tabHistory]);

  const commitAction = useCallback((action: AppStateAction) => {
    if (action.type !== "session/restore") restoreCancelledRef.current = true;
    if (action.type !== "tab/update-view") recoveryRequest.current++;
    const next = appStateReducer(appStateRef.current, action);
    appStateRef.current = next;
    dispatch(action);
    return next;
  }, []);

  const persistBrowsing = useCallback(() => {
    if (adapter.kind !== "tauri" || !restorationReadyRef.current) return;
    const state = appStateRef.current;
    const live = buildSessionSnapshot(state, {
      workspacePaths: workspacesRef.current.map((workspace) => workspace.selection.path),
      activeWorkspacePath: workspaceHistoryRef.current.activeWorkspacePath,
    });
    saveSessionSnapshot(retainMissing(live, initialSnapshot, state, unresolvedRef.current));
  }, [adapter.kind, initialSnapshot]);

  const rememberRecovered = useCallback((moved: ReadonlyMap<string, string>) => {
    if (!moved.size) return;
    setWorkspaceHistory((current) => {
      let next: WorkspaceHistoryState = {
        ...current,
        recentFiles: current.recentFiles.filter((item) => !moved.has(item.path)),
      };
      for (const path of moved.values())
        next = rememberFile(next, { path, name: fileName(path) });
      return next;
    });
    setStatus(translateRef.current("status.recoveredFiles", { count: moved.size }));
  }, []);

  useEffect(() => {
    if (sessionRestored) return;
    let cancelled = false;
    if (initialSnapshot && startupBehaviorRef.current === "restore") {
      void reopenSessionSnapshot(
        initialSnapshot,
        adapter,
        () =>
          !cancelled && !restoreCancelledRef.current && !nativeCloseCommittedRef.current,
        async () => {
          const roots =
            (await workspaceRestoreRunRef.current?.promise) ?? workspacesRef.current;
          return roots.flatMap((root) =>
            root && !closedWorkspaceRestorePathsRef.current.has(root.selection.path)
              ? root.nodes
              : [],
          );
        },
      ).then((result) => {
        if (cancelled) return;
        if (result && !restoreCancelledRef.current) {
          commitAction({ type: "session/restore", state: result.state });
          rememberRecovered(result.relocated);
          setRestoreIssues((current) => [
            ...current,
            ...result.skippedPaths.map((path) => ({ kind: "document" as const, path })),
          ]);
        }
        setSessionRestored(true);
      });
    } else setSessionRestored(true);
    return () => {
      cancelled = true;
    };
  }, [adapter, commitAction, initialSnapshot, sessionRestored, rememberRecovered]);

  useEffect(() => {
    if (!sessionRestored || !workspaceRestored) return;
    const timer = window.setTimeout(persistBrowsing, 300);
    window.addEventListener("pagehide", persistBrowsing);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pagehide", persistBrowsing);
    };
  }, [
    appState,
    workspaces,
    workspaceHistory,
    sessionRestored,
    workspaceRestored,
    restoreIssues,
    persistBrowsing,
  ]);

  useEffect(() => {
    translateRef.current = t;
  }, [t]);

  const destroyNativeWindow = useCallback(() => {
    if (adapter.kind !== "tauri" || nativeCloseCommittedRef.current) return;
    persistBrowsing();
    nativeCloseCommittedRef.current = true;
    setPendingCloseRequest(null);
    void getCurrentWindow()
      .destroy()
      .catch((error: unknown) => {
        nativeCloseCommittedRef.current = false;
        console.error("Failed to destroy the native application window", error);
      });
  }, [adapter.kind, persistBrowsing]);

  const requestNativeWindowClose = useCallback(
    function closeWindow() {
      if (
        adapter.kind !== "tauri" ||
        renameInFlight.current ||
        nativeCloseCommittedRef.current ||
        confirmationPendingRef.current ||
        imageSaveAsPendingRef.current ||
        hasImageReferenceDialog()
      ) {
        return;
      }
      const state = appStateRef.current;
      const dirtyDocumentIds = referencedDirtyDocumentIds(state);
      const pending = pendingCleanWrites(state, state.tabOrder, saveQueuesRef.current);
      if (pending.length) {
        void Promise.all(pending).then(closeWindow);
        return;
      }
      if (dirtyDocumentIds.length > 0) {
        setPendingCloseRequest({
          kind: "window",
          tabIds: [...state.tabOrder],
          discardedTexts: new Map(),
        });
        setCloseSaveError(null);
        return;
      }
      destroyNativeWindow();
    },
    [adapter.kind, destroyNativeWindow],
  );

  useEffect(() => {
    if (adapter.kind === "tauri") return undefined;
    const preventAccidentalClose = (event: BeforeUnloadEvent) => {
      if (!hasReferencedDirtyDocuments(appStateRef.current)) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", preventAccidentalClose);
    return () => window.removeEventListener("beforeunload", preventAccidentalClose);
  }, [adapter.kind]);

  useEffect(() => {
    if (adapter.kind !== "tauri") return undefined;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    const appWindow = getCurrentWindow();
    void appWindow
      .onCloseRequested((event) => {
        event.preventDefault();
        requestNativeWindowClose();
      })
      .then((dispose) => {
        if (disposed) dispose();
        else unlisten = dispose;
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [adapter.kind, requestNativeWindowClose]);

  useEffect(() => {
    void adapter.setNativeMenuLocale?.(locale).catch(() => undefined);
  }, [adapter, locale]);

  useEffect(() => {
    if (adapter.kind !== "tauri") return;
    saveWorkspaceHistory(workspaceHistory);
  }, [adapter.kind, workspaceHistory]);

  useEffect(() => {
    if (adapter.kind === "tauri") saveFavorites(favorites);
  }, [adapter.kind, favorites]);

  useEffect(() => {
    if (adapter.kind !== "tauri" || restoredWorkspacesRef.current) return;
    let cancelled = false;
    const restoreCandidates = initialWorkspaceRestoreCandidatesRef.current;
    let restoreRun = workspaceRestoreRunRef.current;
    if (!restoreRun) {
      restoreRun = {
        promise: Promise.all(
          restoreCandidates.map(async (selection) => {
            try {
              const nodes = await listWorkspaceFiles(selection.path);
              return {
                selection: { path: selection.path, name: selection.name },
                nodes,
              } satisfies OpenWorkspaceState;
            } catch {
              return null;
            }
          }),
        ),
      };
      workspaceRestoreRunRef.current = restoreRun;
    }
    void restoreRun.promise.then((restored) => {
      if (cancelled || restoredWorkspacesRef.current || nativeCloseCommittedRef.current)
        return;
      restoredWorkspacesRef.current = true;
      setWorkspaceRestored(true);
      const available: OpenWorkspaceState[] = [];
      for (const workspace of restored) {
        if (
          workspace &&
          !closedWorkspaceRestorePathsRef.current.has(workspace.selection.path)
        )
          available.push(workspace);
      }
      const manuallyOpenedPaths = workspacesRef.current.map((item) => item.selection.path);
      const missing = restoreCandidates.filter(
        (selection, index) =>
          !restored[index] &&
          !manuallyOpenedPaths.includes(selection.path) &&
          !closedWorkspaceRestorePathsRef.current.has(selection.path),
      );
      setRestoreIssues((current) => [
        ...current,
        ...missing.map(({ path }) => ({ kind: "workspace" as const, path })),
      ]);
      setWorkspaces((current) =>
        appendUniqueWorkspaces(
          current,
          available.filter(
            (item) => !closedWorkspaceRestorePathsRef.current.has(item.selection.path),
          ),
        ),
      );
      setWorkspaceHistory((current) => {
        const requestedPaths = new Set(restoreCandidates.map((item) => item.path));
        const validPaths = new Set([
          ...available.map((item) => item.selection.path),
          ...manuallyOpenedPaths,
        ]);
        const openWorkspaces = current.openWorkspaces.filter(
          (item) => !requestedPaths.has(item.path) || validPaths.has(item.path),
        );
        return {
          ...current,
          openWorkspaces,
          activeWorkspacePath: openWorkspaces.some(
            (item) => item.path === current.activeWorkspacePath,
          )
            ? current.activeWorkspacePath
            : (openWorkspaces.at(-1)?.path ?? null),
        };
      });
      if (available.length > 0) {
        setStatus(
          translateRef.current("status.workspaceRestored", { count: available.length }),
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [adapter, listWorkspaceFiles]);

  useEffect(() => {
    if (!moreMenuVisible && !workspaceMenuVisible) return undefined;
    const close = (event: PointerEvent) => {
      const element = event.target instanceof Element ? event.target : null;
      if (!element?.closest(".more-menu-host")) setMoreMenuVisible(false);
      if (!element?.closest(".workspace-identity-host")) setWorkspaceMenuVisible(false);
    };
    const blur = () => {
      setMoreMenuVisible(false);
      setWorkspaceMenuVisible(false);
    };
    window.addEventListener("blur", blur);
    document.addEventListener("pointerdown", close);
    return () => {
      window.removeEventListener("blur", blur);
      document.removeEventListener("pointerdown", close);
    };
  }, [moreMenuVisible, workspaceMenuVisible]);
  useLayoutEffect(() => {
    if (workspaceMenuVisible && workspaceFocus.current)
      focusMenuItem(workspaceTrigger.current?.parentElement, workspaceFocus.current);
    workspaceFocus.current = null;
  }, [workspaceMenuVisible]);

  const activeTab = selectActiveTab(appState);
  const activeSession = activeTab
    ? selectCurrentSession(appState, activeTab.id)
    : undefined;
  const focusedRoot = appState.workspaceFocus?.root;
  const editorGroups = selectEditorGroups(appState);
  const visibleTabs = editorGroups.reduce((n, g) => n + g.tabs.length, 0);
  const canGoBack = selectCanNavigateBack(appState);
  const canGoForward = selectCanNavigateForward(appState);
  const editorMode =
    activeSession?.mode === "sourceOnly"
      ? "source"
      : (activeTab?.current.view.editorMode ?? "visual");
  const activeDocumentPath = activeSession?.path;
  useLayoutEffect(() => {
    closeContextMenu();
    setMoreMenuVisible(false);
    setWorkspaceMenuVisible(false);
  }, [activeTab?.id, activeSession?.id, editorMode, closeContextMenu]);
  useLayoutEffect(() => {
    const box = sidebarBody.current;
    if (!box || sidebarMode !== "files" || sidebarCollapsed) return;
    if (fileScroll.current.path === activeDocumentPath)
      box.scrollTop = fileScroll.current.top;
    fileScroll.current = { top: box.scrollTop, path: activeDocumentPath };
  }, [activeDocumentPath, sidebarMode, sidebarCollapsed]);
  const scanBacklinks = useCallback(
    (signal: AbortSignal, mentions = false, alias?: string) =>
      findBacklinks(
        adapter,
        workspacesRef.current,
        appStateRef.current,
        backlinkPath!,
        signal,
        mentions,
        alias,
      ),
    [adapter, backlinkPath],
  );
  if (backlinkPath && activeDocumentPath !== backlinkPath) setBacklinkPath(null);
  const sidebarFolder =
    !workspaces.length && activeDocumentPath ? containingFolder(activeDocumentPath) : null;
  const activeDocumentWorkspacePath = activeDocumentPath
    ? owningRoot(activeDocumentPath, workspaces)
    : undefined;
  function openNoteImages() {
    if (!activeSession || !activeTab || isUntitledPath(activeSession.path)) return;
    setMoreMenuVisible(false);
    const { path, text, editorKey } = activeSession;
    const id = activeTab.id;
    const directory = activeDocumentWorkspacePath
      ? getWorkspaceImageDirectory(workspaceHistoryRef.current, activeDocumentWorkspacePath)
      : null;
    setInventory({
      note: { path, text },
      directory,
      locate: (position, imageSource) => {
        const state = appStateRef.current;
        const tab = selectActiveTab(state);
        const current = tab && selectCurrentSession(state, tab.id);
        setInventory(null);
        if (
          tab?.id !== id ||
          !current ||
          current.editorKey !== editorKey ||
          current.path !== path ||
          current.text !== text
        ) {
          setStatus({
            error: zh
              ? "文档已变化，请重新打开本篇图片"
              : "Note changed. Reopen Note images.",
          });
          return;
        }
        setEditorRevealForTab(id, {
          documentId: current.id,
          position: normalizedSource(text.slice(0, position)).length,
          imageSource,
          semanticPosition: semanticPositionFromMarkdown(text, position),
          requestId: revealCounter.current++,
        });
      },
      others: Object.values(appStateRef.current.sessions)
        .filter((s) => s.kind === "markdown" && s.path !== path && !isUntitledPath(s.path))
        .map(({ path, text }) => ({ path, text })),
      update:
        readingMode || activeLocked || activeSession.externalChange
          ? undefined
          : (plan, commit) => {
              const state = appStateRef.current;
              const tab = selectActiveTab(state);
              const session = tab && selectCurrentSession(state, tab.id);
              if (
                !tab ||
                tab.id !== id ||
                !session ||
                session.editorKey !== editorKey ||
                session.path !== path ||
                session.text !== text ||
                session.externalChange ||
                readingModeRef.current ||
                locksRef.current.has(id) ||
                renameInFlight.current ||
                (session.mode === "sourceOnly" ? "source" : tab.current.view.editorMode) !==
                  editorMode
              )
                return false;
              const host = Array.from(
                document.querySelectorAll<HTMLElement>(
                  ".external-document-view[data-editor-tab]",
                ),
              ).find(
                (el) => el.dataset.editorTab === id && el.dataset.session === session.id,
              );
              return !!host && updateImages(host, editorMode, plan, commit);
            },
    });
  }
  const followedDocumentKey = JSON.stringify([
    activeTab?.id,
    activeDocumentPath,
    activeDocumentWorkspacePath,
  ]);
  const [lastFollowedDocumentKey, setLastFollowedDocumentKey] = useState("");
  if (lastFollowedDocumentKey !== followedDocumentKey) {
    // Follow navigation before rendering; typing or choosing an action root does not
    // pull the sidebar back to the document's workspace on the next render.
    setLastFollowedDocumentKey(followedDocumentKey);
    if (activeDocumentWorkspacePath) {
      setWorkspaceHistory((current) =>
        activateRememberedWorkspace(current, activeDocumentWorkspacePath),
      );
    }
  }
  const activeWorkspace = useMemo(
    () =>
      workspaces.find(
        (item) =>
          item.selection.path === (focusedRoot ?? workspaceHistory.activeWorkspacePath),
      ) ??
      workspaces[0] ??
      null,
    [workspaceHistory.activeWorkspacePath, workspaces, focusedRoot],
  );
  const workspace = activeWorkspace?.selection ?? null;
  const appearanceFor = (path: string) =>
    workspaceHistory.openWorkspaces.find((item) => item.path === path)?.appearance ??
    defaultCover(path, settings.notebookMark);
  function editWorkspaceStyle(selection: WorkspaceSelection) {
    setWorkspaceMenuVisible(false);
    setStyleTarget(selection);
  }
  function closeWorkspaceStyle() {
    setStyleTarget(null);
    workspaceTrigger.current?.focus({ preventScroll: true });
  }
  const workspaceCaptions = useMemo(
    () =>
      parentCaptions(
        workspaces.map((item) => item.selection),
        { duplicatesOnly: true },
      ),
    [workspaces],
  );
  const activeParent = workspace && workspaceCaptions.get(workspace.path);
  const cleanupAction: MenuAction | undefined =
    workspace && adapter.scanUnusedImages && adapter.trashUnusedImages
      ? {
          icon: <MenuIcon name="cleanup" />,
          label: zh ? "清理未引用图片…" : "Unused images…",
          keywords:
            "清理图片 图片清理 清理附件 附件清理 删除图片 无用图片 cleanup remove orphan unused images",
          qualified: !!activeParent,
          path: workspace.path,
          hint:
            (activeDocumentWorkspacePath && activeDocumentWorkspacePath !== workspace.path
              ? zh
                ? "仅限 "
                : "Only "
              : "") +
            (activeParent
              ? activeParent.replace(/\/$/u, "") + "/" + workspace.name
              : workspace.name),
          run: () => {
            setWorkspaceMenuVisible(false);
            setMoreMenuVisible(false);
            setCleanupRoot(workspace.path);
          },
        }
      : undefined;
  const recentRoots = workspaceMenuVisible
    ? workspaceHistory.recentWorkspaces
        .filter((recent) => !workspaces.some((item) => item.selection.path === recent.path))
        .slice(0, 6)
    : [];
  const recentDocs = workspaceMenuVisible
    ? workspaceHistory.recentFiles
        .filter((item) => !focusedRoot || owningRoot(item.path, workspaces) === focusedRoot)
        .slice(0, 6)
    : [];
  const localDocs =
    workspace && workspaceMenuVisible
      ? recentDocs.filter(({ path }) => owningRoot(path, workspaces) === workspace.path)
      : [];
  const recentGroups =
    localDocs.length && localDocs.length < recentDocs.length
      ? [
          {
            title: zh ? "当前工作区 · 最近文件" : "Recent in this workspace",
            files: localDocs,
          },
          {
            title: zh ? "其他最近文件" : "Other recent files",
            files: recentDocs.filter((file) => !localDocs.includes(file)),
          },
        ]
      : recentDocs.length
        ? [{ title: t("menu.recentFiles"), files: recentDocs }]
        : [];
  const recentNames = workspaceMenuVisible
    ? ambiguousNoteNames(recentDocs.map((file) => file.name))
    : null;
  const recentParents = workspaceMenuVisible
    ? parentCaptions([...workspaces.map((w) => w.selection), ...recentRoots, ...recentDocs])
    : null;
  if (recentParents && workspaces.length > 1) {
    for (const { path } of recentDocs) {
      const root = owningRoot(path, workspaces);
      const selection = workspaces.find((w) => w.selection.path === root)?.selection;
      if (!selection) continue;
      const owner = workspaceCaptions.get(selection.path);
      const rootLabel = owner
        ? owner.replace(/\/$/u, "") + "/" + selection.name
        : selection.name;
      const parent = recentParents.get(path);
      const relative = path
        .slice(selection.path.length)
        .replaceAll("\\", "/")
        .replace(/^\//u, "");
      const dir = relative.slice(0, Math.max(0, relative.lastIndexOf("/")));
      const tail = parent && dir.endsWith(parent) ? parent : dir;
      recentParents.set(path, tail ? rootLabel + " / " + tail : rootLabel);
    }
  }
  const searchRoots = useMemo<WorkspaceSearchRoot[]>(
    () =>
      workspaces
        .filter((item) => !focusedRoot || item.selection.path === focusedRoot)
        .map(({ selection }) => ({
          path: selection.path,
          showHidden: getWorkspaceShowHidden(workspaceHistory, selection.path),
        })),
    [workspaces, workspaceHistory, focusedRoot],
  );
  const searchWorkspaces = useMemo(
    () => adapter.searchWorkspaces?.bind(adapter),
    [adapter],
  );
  const showWorkspaceSearch = useCallback(() => {
    if (
      confirmationPendingRef.current ||
      imageSaveAsPendingRef.current ||
      hasImageReferenceDialog()
    )
      return;
    if (!searchWorkspaces) {
      setStatus(t("search.unavailable"));
      return;
    }
    setFocusMode(false);
    setWorkspaceSearchVisible(true);
    setQuickOpenVisible(false);
    setMoreMenuVisible(false);
  }, [searchWorkspaces, t]);
  const allWorkspaceFiles = useMemo<readonly QuickOpenCandidate[]>(
    () =>
      workspaces.flatMap((item) =>
        flattenMarkdown(item.nodes).map((node) => ({
          node,
          workspace: item.selection,
        })),
      ),
    [workspaces],
  );
  const inspectCurrentLinks = useCallback(
    async (signal: AbortSignal) => {
      const session = backlinkPath && appStateRef.current.sessions[backlinkPath];
      if (!session) throw Error("No active document");
      return checkLinks(
        adapter,
        session.path,
        session.text,
        session.dirty,
        workspacesRef.current
          .map((w) => w.selection.path)
          .filter((root) => pathIsAtOrBelow(session.path, root))
          .sort((a, b) => b.length - a.length)[0] ?? "",
        allWorkspaceFiles.map((item) => item.node.path),
        signal,
      );
    },
    [adapter, backlinkPath, allWorkspaceFiles],
  );
  const linkCatalog = useMemo(
    () => ({
      files: allWorkspaceFiles,
      read: async (path: string) => {
        const session = appStateRef.current.sessions[path];
        if (session) return session.text;
        const result = await adapter.openDocument(path);
        return result.status === "editable" &&
          result.documentKind === "markdown" &&
          result.path === path
          ? result.content
          : undefined;
      },
    }),
    [adapter, allWorkspaceFiles],
  );
  const quickOpenFiles = useMemo(() => {
    if (!quickOpenVisible) return [];
    return quickCandidates(
      appState,
      allWorkspaceFiles,
      workspaceHistory.recentFiles,
      tabsOnly ? tabQuery : quickOpenQuery,
      tabsOnly,
      quickScope ? (path) => pathIsAtOrBelow(path, quickScope) : undefined,
    );
  }, [
    appState,
    workspaceHistory.recentFiles,
    tabsOnly,
    tabQuery,
    allWorkspaceFiles,
    quickOpenQuery,
    quickOpenVisible,
    quickScope,
  ]);

  const nextTabId = useCallback(() => `tab-${tabCounter.current++}`, []);

  const editSessionDocument = useCallback(
    (documentId: string, text: string) => {
      const next = commitAction(editDocument(documentId, text));
      if (!next.sessions[documentId]?.dirty)
        setSaveFailure((failure) => (failure?.documentId === documentId ? null : failure));
    },
    [commitAction],
  );

  const setEditorRevealForTab = useCallback(
    (tabId: string, reveal: PendingEditorReveal | null) => {
      setEditorReveals((current) => {
        if (reveal) return { ...current, [tabId]: reveal };
        if (!current[tabId]) return current;
        const next = { ...current };
        delete next[tabId];
        return next;
      });
    },
    [],
  );

  const activateWorkspace = useCallback((path: string) => {
    setWorkspaceHistory((current) => activateRememberedWorkspace(current, path));
  }, []);

  const changeScope = useCallback(
    (root: string | null, available = workspacesRef.current) => {
      if ([...composingEditors.current.values()].some((el) => isActiveEditorSurface(el)))
        return;
      for (const group of appStateRef.current.editorGroups) {
        const requests = documentOpenRequestsRef.current;
        requests.set(group.id, (requests.get(group.id) ?? 0) + 1);
      }
      setPendingTab(null);
      setWorkspaceMenuVisible(false);
      setQuickOpenVisible(false);
      if (root) activateWorkspace(root);
      commitAction({
        type: "workspace/scope",
        root,
        roots: available.map((item) => item.selection.path),
      });
    },
    [activateWorkspace, commitAction],
  );
  const lastSearchRoot = useRef(focusedRoot);
  useLayoutEffect(() => {
    if (lastSearchRoot.current === focusedRoot) return;
    lastSearchRoot.current = focusedRoot;
    setWorkspaceSearchViewState(createWorkspaceSearchViewState());
  }, [focusedRoot]);
  const addWorkspace = useCallback(
    async (selection: WorkspaceSelection) => {
      const existing = workspaces.find((item) => item.selection.path === selection.path);
      if (existing) {
        if (appStateRef.current.workspaceFocus) changeScope(selection.path);
        else activateWorkspace(selection.path);
        return existing;
      }
      const nodes = await listWorkspaceFiles(selection.path);
      const opened = { selection, nodes } satisfies OpenWorkspaceState;
      setWorkspaces((current) => appendUniqueWorkspaces(current, [opened]));
      setWorkspaceHistory((current) => rememberWorkspace(current, selection));
      if (appStateRef.current.workspaceFocus)
        changeScope(
          selection.path,
          appendUniqueWorkspaces(workspacesRef.current, [opened]),
        );
      return opened;
    },
    [activateWorkspace, changeScope, listWorkspaceFiles, workspaces],
  );

  const openDocument = useCallback(
    async (
      path: string,
      disposition: LinkDisposition = "current",
      anchor?: string,
      targetLine?: number,
      target: DocumentOpenTarget = {},
    ) => {
      if (renameInFlight.current) return;
      const openingGeneration = renameGeneration.current;
      restoreCancelledRef.current = true;
      recoveryRequest.current++;
      const initialState = appStateRef.current;
      const missingBookmark = (position: number | null) => {
        if (!target.bookmark) return false;
        if (position !== null) {
          setStaleBookmark(undefined);
          return false;
        }
        setStaleBookmark(target.bookmark);
        setStatus({
          error:
            locale === "zh-CN"
              ? "原章节已变化，请在原文中重新绑定"
              : "Section changed. Rebind in the original document.",
        });
        return true;
      };
      const initialTab = target.sourceTabId
        ? initialState.tabs[target.sourceTabId]
        : selectActiveTab(initialState);
      const groupId =
        target.groupId ??
        (initialTab ? selectTabGroupId(initialState, initialTab.id) : undefined) ??
        selectActiveEditorGroup(initialState)?.id;
      if (!groupId) return;
      const initialGroupTabId = initialState.editorGroups.find(
        (group) => group.id === groupId,
      )?.activeTabId;
      // Capture the destination before disk I/O. A later click in another split
      // must not redirect this request, and a double-click must win over preview.
      const requestId = (documentOpenRequestsRef.current.get(groupId) ?? 0) + 1;
      if (disposition === "current" || target.restoreView)
        documentOpenRequestsRef.current.set(groupId, requestId);
      const initialSession = initialTab
        ? selectCurrentSession(initialState, initialTab.id)
        : undefined;
      if (
        target.markdownLink &&
        disposition === "current" &&
        initialTab?.current.path === path &&
        initialSession?.kind === "markdown"
      ) {
        // In-page navigation uses the current (possibly unsaved) body. Reading
        // the disk here breaks anchors in untitled or externally moved files.
        if (anchor || target.highlightFrom !== undefined) {
          const found = findMarkdownAnchorPosition(initialSession.text, anchor);
          if (missingBookmark(found)) return;
          const position = found ?? 0;
          commitAction(
            navigateToView(
              initialTab.id,
              createViewState({
                ...initialTab.current.view,
                anchor,
                selectionFrom: position,
                selectionTo: position,
                visualSelectionFrom: position,
                visualSelectionTo: position,
              }),
            ),
          );
          setEditorRevealForTab(initialTab.id, {
            documentId: initialSession.id,
            highlightFrom: target.highlightFrom,
            onHighlightResolved: target.onHighlightResolved,
            anchor,
            headingText: extractOutline(initialSession.text).find(
              (item) => item.from === position,
            )?.title,
            position,
            requestId: revealCounter.current++,
          });
        }
        return;
      }
      const requestIsCurrent = () => {
        if (openingGeneration !== renameGeneration.current) return false;
        const state = appStateRef.current;
        const group = state.editorGroups.find((item) => item.id === groupId);
        if (!group) return false;
        if (disposition !== "current" && !target.restoreView) return true;
        if (documentOpenRequestsRef.current.get(groupId) !== requestId) return false;
        // New, moved, or explicitly opened tabs can change the displayed page
        // without passing through the tab-selection handler.
        if (group.activeTabId !== initialGroupTabId) return false;
        // A current-tab navigation belongs to that exact Tab in that exact group.
        // Closing or moving it while disk I/O runs must not resurrect or overwrite it.
        return (
          target.treePreview ||
          target.restoreView !== undefined ||
          !initialTab ||
          selectTabGroupId(state, initialTab.id) === groupId
        );
      };
      setBusy(true);
      try {
        const result = await adapter.openDocument(path);
        if (!requestIsCurrent()) return;
        if (result.status === "blocked") {
          const error =
            result.reason === "largeDataUri"
              ? t("status.openFailedDataUri")
              : result.reason === "lineTooLong"
                ? t("status.openFailedLongLine")
                : t("status.openFailedUtf8");
          if (target.onOpenError) target.onOpenError(error);
          else setStatus({ error });
          return;
        }
        if (target.markdownLink && result.documentKind !== "markdown") {
          setStatus({ error: t("status.linkNotFound", { target: path }) });
          return;
        }

        const document = toOpenDocument(result);
        const currentState = appStateRef.current;
        const focusedGroupAfterRead = currentState.activeEditorGroupId;
        const currentTab = initialTab ? currentState.tabs[initialTab.id] : undefined;
        const cached = currentState.sessions[document.path];
        const navigationText =
          cached && (cached.dirty || referencedDocumentIds(currentState).has(cached.id))
            ? cached.text
            : result.content;
        const hit = target.searchHit && resolveSearchHit(navigationText, target.searchHit);
        if (target.searchHit && !hit) {
          setStatus({ error: t("status.searchStale") });
          return;
        }
        const resolvedLine = hit?.line ?? targetLine;
        const found =
          result.documentKind === "markdown" && anchor
            ? findMarkdownAnchorPosition(navigationText, anchor)
            : null;
        if (missingBookmark(found)) return;
        const anchorPosition =
          hit?.position ??
          (target.searchColumn !== undefined && targetLine
            ? sourcePositionAtLine(navigationText, targetLine, target.searchColumn)
            : (found ?? 0));
        const anchorHeading =
          anchor && result.documentKind === "markdown"
            ? extractOutline(navigationText).find((item) => item.from === anchorPosition)
                ?.title
            : undefined;
        const targetView = createViewState(
          target.restoreView
            ? {
                ...target.restoreView,
                editorMode:
                  result.documentKind === "text" || result.mode === "sourceOnly"
                    ? "source"
                    : target.restoreView.editorMode,
              }
            : {
                anchor,
                editorMode:
                  result.documentKind === "text" || result.mode === "sourceOnly"
                    ? "source"
                    : currentTab?.current.path === document.path
                      ? currentTab.current.view.editorMode
                      : "visual",
                selectionFrom: anchorPosition,
                selectionTo: anchorPosition,
                visualSelectionFrom: anchorPosition,
                visualSelectionTo: anchorPosition,
              },
        );

        // Keep the source project's last page when crossing roots, including
        // Quick Open. An in-document anchor always stays in its original tab.
        const keepSourceTab =
          disposition === "current" &&
          currentTab &&
          currentTab.current.path !== document.path &&
          (crossesWorkspace(currentTab.current.path) ||
            (target.markdownLink &&
              (!currentTab.preview ||
                currentState.sessions[currentTab.current.documentId]?.dirty)));
        function crossesWorkspace(from: string) {
          const scope = currentState.workspaceFocus;
          if (scope) return owningRoot(document.path, workspaces) !== scope.root;
          if (workspaces.length < 2 || isUntitledPath(from)) return false;
          return owningRoot(from, workspaces) !== owningRoot(document.path, workspaces);
        }
        const focusDestination =
          focusedGroupAfterRead === groupId ||
          (target.restoreView !== undefined &&
            initialState.activeEditorGroupId === focusedGroupAfterRead);

        let targetTabId: string;
        if (target.treePreview) {
          // An unedited preview belongs to its project even in combined mode.
          if (workspaces.length > 1 && !currentState.workspaceFocus) {
            const group = currentState.editorGroups.find((item) => item.id === groupId);
            const preview = group?.tabIds
              .map((id) => currentState.tabs[id])
              .find((tab) => tab?.preview);
            if (
              preview &&
              crossesWorkspace(preview.current.path) &&
              !group?.tabIds.some(
                (id) => currentState.tabs[id]?.current.path === document.path,
              )
            ) {
              commitAction(keepTabOpen(preview.id));
            }
          }
          const next = commitAction(
            openPreviewTab(
              nextTabId(),
              document,
              groupId,
              target.keepOpen,
              focusDestination,
            ),
          );
          const group = selectEditorGroups(next).find((item) => item.id === groupId);
          if (!group?.activeTab) return;
          targetTabId = group.activeTab.id;
        } else if (disposition === "current" && currentTab && !keepSourceTab) {
          targetTabId = currentTab.id;
          if (currentTab.current.path !== document.path || anchor) {
            commitAction(
              openInCurrent(currentTab.id, document, currentTab.current.view, targetView),
            );
          }
        } else {
          targetTabId = nextTabId();
          commitAction(
            openInNewTab(
              targetTabId,
              document,
              disposition !== "newBackground",
              targetView,
              groupId,
              Boolean(keepSourceTab),
              focusDestination,
            ),
          );
        }
        setEditorRevealForTab(
          targetTabId,
          anchor ||
            target.highlightFrom !== undefined ||
            (target.searchColumn !== undefined && targetLine)
            ? {
                documentId: document.path,
                highlightFrom: target.highlightFrom,
                onHighlightResolved: target.onHighlightResolved,
                anchor,
                headingText: target.searchColumn !== undefined ? undefined : anchorHeading,
                position: anchorPosition,
                semanticPosition:
                  target.searchColumn !== undefined && result.documentKind === "markdown"
                    ? semanticPositionFromMarkdown(navigationText, anchorPosition)
                    : undefined,
                focus: target.searchColumn !== undefined ? focusDestination : undefined,
                requestId: revealCounter.current++,
              }
            : null,
        );
        if (target.searchColumn !== undefined && targetLine) {
          const openedTab = appStateRef.current.tabs[targetTabId];
          if (openedTab) {
            // Opening a result has already recorded the destination visit. Only
            // an explicit move within the same active page needs another one.
            const locate =
              focusDestination &&
              initialTab?.id === targetTabId &&
              initialTab.current.documentId === document.path
                ? navigateToView
                : updateView;
            commitAction(
              locate(
                targetTabId,
                createViewState({
                  ...openedTab.current.view,
                  selectionFrom: anchorPosition,
                  selectionTo: anchorPosition,
                }),
              ),
            );
          }
        }
        setCodeTargetLines((current) => {
          const next = { ...current };
          if (resolvedLine) next[targetTabId] = resolvedLine;
          else delete next[targetTabId];
          return next;
        });
        setStatus(
          disposition === "newBackground"
            ? t("status.openedBackground", { name: fileName(path) })
            : result.mode === "sourceOnly"
              ? t("status.openedSource", { name: fileName(path) })
              : "",
        );
        const containingWorkspace = workspaces
          .filter(
            (item) =>
              result.path === item.selection.path ||
              result.path.startsWith(`${item.selection.path.replace(/\/$/u, "")}/`),
          )
          .sort(
            (left, right) => right.selection.path.length - left.selection.path.length,
          )[0];
        setWorkspaceHistory((current) => {
          let next = rememberFile(
            current,
            { path: result.path, name: fileName(result.path) },
            Date.now(),
          );
          if (
            containingWorkspace &&
            disposition !== "newBackground" &&
            focusedGroupAfterRead === groupId
          ) {
            next = activateRememberedWorkspace(next, containingWorkspace.selection.path);
          }
          return next;
        });
        setQuickOpenVisible(false);
        setRestoreIssues((current) =>
          current.filter((item) => item.kind !== "document" || item.path !== path),
        );
      } catch (error) {
        if (requestIsCurrent()) {
          const reason = readableError(error);
          if (target.onOpenError) {
            if (/no such file|os error 2\)|^missing /iu.test(reason)) {
              target.onOpenError(
                locale === "zh-CN"
                  ? "找不到文件，请核对位置或选择其他结果。"
                  : "File not found. Check its location or choose another result.",
              );
            } else if (/permission denied|access is denied/iu.test(reason)) {
              target.onOpenError(
                locale === "zh-CN"
                  ? "没有读取权限，请检查文件权限后重试。"
                  : "Access denied. Check read permissions and try again.",
              );
            } else target.onOpenError(t("status.openFailed", { error: reason }));
          } else setStatus({ error: t("status.openFailed", { error: reason }) });
        }
      } finally {
        setBusy(false);
      }
    },
    [adapter, commitAction, locale, nextTabId, setEditorRevealForTab, t, workspaces],
  );

  const selectOpenTab = useCallback(
    (tabId: string) => {
      const state = appStateRef.current;
      const group = state.editorGroups.find((item) => item.tabIds.includes(tabId));
      if (!group) return;
      if (group.activeTabId !== tabId) {
        scheduleTabView(state, group.id, tabId);
        documentOpenRequestsRef.current.set(
          group.id,
          (documentOpenRequestsRef.current.get(group.id) ?? 0) + 1,
        );
      }
      commitAction(activateTab(tabId));
      setQuickOpenVisible(false);
    },
    [commitAction, scheduleTabView],
  );
  const draftsSearch = (query: string, sensitive: boolean) =>
    searchDrafts(appStateRef.current, query, sensitive);
  const openSearchMatch = (match: WorkspaceSearchMatch) => {
    if (match.draftKey === undefined) {
      void openDocument(match.path, "current", undefined, match.line, {
        treePreview: true,
        searchColumn: match.column,
        searchHit: match,
      });
      return;
    }
    const state = appStateRef.current;
    const session = state.sessions[match.path];
    const tab = state.tabOrder
      .map((id) => state.tabs[id])
      .find((t) => t?.current.documentId === match.path);
    const hit = session && resolveSearchHit(session.text, match);
    if (!tab || !session || session.editorKey !== match.draftKey || !hit) {
      setStatus({ error: t("status.searchStale") });
      return;
    }
    selectOpenTab(tab.id);
    commitAction(
      navigateToView(
        tab.id,
        createViewState({
          ...tab.current.view,
          selectionFrom: hit.position,
          selectionTo: hit.position,
        }),
      ),
    );
    setCodeTargetLines((current) => ({ ...current, [tab.id]: hit.line }));
    setEditorRevealForTab(tab.id, {
      documentId: session.id,
      position: hit.position,
      semanticPosition:
        session.kind === "markdown"
          ? semanticPositionFromMarkdown(session.text, hit.position)
          : undefined,
      focus: true,
      requestId: revealCounter.current++,
    });
  };
  const reopenClosed = useCallback(() => {
    const entry = closedFiles.current.shift();
    setHasClosedFiles(closedFiles.current.length > 0);
    if (!entry) return;
    const state = appStateRef.current;
    const groupId = state.editorGroups.some((g) => g.id === entry.groupId)
      ? entry.groupId
      : undefined;
    void openDocument(entry.path, "newForeground", undefined, undefined, {
      groupId,
      restoreView: entry.view,
    });
  }, [openDocument]);
  const associatedOpenDocumentRef = useRef(openDocument);
  useEffect(() => {
    associatedOpenDocumentRef.current = openDocument;
  }, [openDocument]);

  useEffect(() => {
    const listen = adapter.listenOpenedDocumentPaths;
    if (!listen) return undefined;

    let disposed = false;
    let unlisten: (() => void) | undefined;
    let opens = Promise.resolve();
    void listen
      .call(adapter, (paths) => {
        opens = opens.then(async () => {
          for (const path of paths) {
            if (disposed) return;
            await associatedOpenDocumentRef.current(path, "newForeground");
          }
        });
      })
      .then((stop) => {
        if (disposed) stop();
        else unlisten = stop;
      })
      .catch((error) => {
        if (!disposed) {
          setStatus({
            error: translateRef.current("status.openFailed", {
              error: readableError(error),
            }),
          });
        }
      });

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [adapter]);

  const openWorkspace = useCallback(
    async (folder?: WorkspaceSelection) => {
      setBusy(true);
      try {
        const selection = folder ?? (await adapter.pickWorkspace());
        if (!selection) {
          setStatus(t("status.workspaceCancelled"));
          return false;
        }
        await addWorkspace(selection);
        setRestoreIssues((current) =>
          current.filter(
            (item) => item.kind !== "workspace" || item.path !== selection.path,
          ),
        );
        setStatus(t("status.workspaceOpened", { name: selection.name }));
        return true;
      } catch (error) {
        setStatus({ error: t("status.workspaceFailed", { error: readableError(error) }) });
        return false;
      } finally {
        setBusy(false);
      }
    },
    [adapter, addWorkspace, t],
  );

  const retryRestore = async (entry: RestoreNoticeEntry, relocate = false) => {
    if (
      restorePendingRef.current ||
      confirmationPendingRef.current ||
      imageSaveAsPendingRef.current ||
      hasImageReferenceDialog()
    )
      return;
    restorePendingRef.current = true;
    setRestorePending([entry.path]);
    const request = ++recoveryRequest.current;
    const current = () =>
      request === recoveryRequest.current &&
      !nativeCloseCommittedRef.current &&
      !confirmationPendingRef.current &&
      unresolvedRef.current.includes(entry);
    try {
      let paths: Map<string, string>;
      let workspace: OpenWorkspaceState | undefined;
      if (entry.kind === "workspace") {
        const selection = relocate
          ? await adapter.pickWorkspace()
          : { path: entry.path, name: fileName(entry.path) };
        if (!selection || !current()) return;
        const nodes = await listWorkspaceFiles(selection.path);
        if (!current()) return;
        workspace = { selection, nodes };
        paths = mappedWorkspaceFiles(
          entry.path,
          selection.path,
          nodes,
          restoreIssues.filter((i) => i.kind === "document").map((i) => i.path),
        );
      } else {
        const target = relocate ? await adapter.pickDocument() : entry;
        if (!target || !current()) return;
        paths = new Map([[entry.path, target.path]]);
      }
      const files = new Map<string, EditableDocumentResult>();
      const destinations = new Set<string>();
      for (const [old, path] of paths) {
        if (!current()) return;
        try {
          const file = await adapter.openDocument(path);
          if (
            file.status !== "editable" ||
            (workspace && file.path !== path) ||
            destinations.has(file.path)
          )
            continue;
          const state = appStateRef.current;
          if (
            state.sessions[file.path]?.dirty ||
            state.tabOrder.some((id) => state.tabs[id]?.current.path === file.path)
          )
            continue;
          files.set(old, file);
          destinations.add(file.path);
        } catch {
          /* Leave individual failed files available for retry. */
        }
      }
      if (!current()) return;
      const moved = new Map<string, string>();
      if (initialSnapshot && files.size) {
        const recovered = restoredState(initialSnapshot, files);
        const before = appStateRef.current;
        if (commitAction({ type: "session/recover", state: recovered }) !== before)
          for (const [old, file] of files) moved.set(old, file.path);
      }
      if (workspace) {
        const opened = workspace;
        setWorkspaces((previous) => appendUniqueWorkspaces(previous, [opened]));
        setWorkspaceHistory((previous) =>
          rememberWorkspace(
            {
              ...previous,
              recentWorkspaces: previous.recentWorkspaces.filter(
                (item) => item.path !== entry.path,
              ),
            },
            opened.selection,
          ),
        );
        setStatus(t("status.workspaceOpened", { name: workspace.selection.name }));
      } else if (!moved.size) {
        setStatus({ error: t("status.recoveryUnavailable") });
        return;
      }
      rememberRecovered(moved);
      setRestoreIssues((previous) =>
        previous.filter((item) =>
          item.kind === "workspace" ? item !== entry : !moved.has(item.path),
        ),
      );
    } catch (error) {
      if (current())
        setStatus({ error: t("status.openFailed", { error: readableError(error) }) });
    } finally {
      restorePendingRef.current = false;
      setRestorePending([]);
    }
  };

  const forgetRestore = (entry: RestoreNoticeEntry) => {
    recoveryRequest.current++;
    if (confirmationPendingRef.current) return;
    setRestoreIssues((current) =>
      current.filter((item) => item.kind !== entry.kind || item.path !== entry.path),
    );
    setWorkspaceHistory((current) =>
      entry.kind === "workspace"
        ? {
            ...current,
            recentWorkspaces: current.recentWorkspaces.filter(
              (item) => item.path !== entry.path,
            ),
          }
        : {
            ...current,
            recentFiles: current.recentFiles.filter((item) => item.path !== entry.path),
          },
    );
  };

  const exportActiveDocument = useCallback(
    async (
      format: ExportFormat,
      allowRemoteImages: boolean,
      extras?: readonly import("../../features/export/buildHtmlExport").ExportChapter[],
    ) => {
      if (
        exportingRef.current ||
        confirmationPendingRef.current ||
        imageSaveAsPendingRef.current ||
        hasImageReferenceDialog()
      )
        return;
      const state = appStateRef.current;
      const tab = selectActiveTab(state);
      const session = tab ? selectCurrentSession(state, tab.id) : undefined;
      if (
        !session ||
        session.kind !== "markdown" ||
        session.mode === "sourceOnly" ||
        !(format === "html" ? adapter.exportHtml : adapter.exportPdf)
      ) {
        setStatus(t("export.unavailable"));
        return;
      }
      exportingRef.current = true;
      setExporting(true);
      setExportFailure(null);
      setMoreMenuVisible(false);
      setStatus(t("export.busy"));
      // Capture a snapshot, not a save: subsequent edits remain dirty and independent.
      const { text, path } = session;
      const title = fileName(path).replace(/\.(md|markdown)$/iu, "");
      try {
        const { prepareShareableHtml } =
          await import("../../features/export/prepareShareableHtml");
        const { html, images } = await prepareShareableHtml(
          text,
          {
            title,
            pdf: format === "pdf",
            documentPath: isUntitledPath(path) ? undefined : path,
          },
          extras,
        );
        const latestState = appStateRef.current;
        // Closed clean sessions are just a cache, not open files. Keep the
        // captured source protected even if its tab closes during export setup.
        const excludedPaths = [
          ...new Set([
            path,
            ...(extras ?? []).map((c) => c.documentPath),
            ...[...referencedDocumentIds(latestState)].map(
              (id) => latestState.sessions[id]?.path,
            ),
          ]),
        ].filter(
          (item): item is string => typeof item === "string" && !isUntitledPath(item),
        );
        const result =
          format === "html"
            ? await adapter.exportHtml!(
                `${title}.html`,
                html,
                excludedPaths,
                images,
                allowRemoteImages,
              )
            : await adapter.exportPdf!(
                `${title}.pdf`,
                html,
                excludedPaths,
                images,
                allowRemoteImages,
              );
        setStatus(
          result
            ? t("export.success", { name: fileName(result.path) })
            : t("export.cancelled"),
        );
      } catch (error) {
        const message =
          typeof error === "object" &&
          error !== null &&
          "code" in error &&
          error.code === "htmlExportSourceTooLarge"
            ? t("export.sourceTooLarge")
            : exportErrorMessage(error, locale, readableError(error));
        setExportFailure({ documentId: session.id, error: message });
        setStatus(t("export.failed", { error: message }));
      } finally {
        exportingRef.current = false;
        setExporting(false);
      }
    },
    [adapter, t, locale],
  );

  const removeWorkspace = useCallback(
    (selection: WorkspaceSelection) => {
      const scope = appStateRef.current.workspaceFocus;
      if (
        scope &&
        [...composingEditors.current.values()].some((el) => isActiveEditorSurface(el))
      )
        return;
      if (scope)
        changeScope(
          scope.root === selection.path ? null : scope.root,
          workspacesRef.current.filter((item) => item.selection.path !== selection.path),
        );
      closedWorkspaceRestorePathsRef.current.add(selection.path);
      workspaceVisibilityRequestsRef.current.set(
        selection.path,
        (workspaceVisibilityRequestsRef.current.get(selection.path) ?? 0) + 1,
      );
      setWorkspaces((current) =>
        current.filter((item) => item.selection.path !== selection.path),
      );
      setWorkspaceHistory((current) => forgetOpenWorkspace(current, selection.path));
      setStatus(t("status.workspaceClosed", { name: selection.name }));
    },
    [t, changeScope],
  );

  const newDocument = useCallback(
    (
      kind: "markdown" | "text" = "markdown",
      groupId?: string,
      template?: DocumentTemplate,
    ) => {
      if (
        readingModeRef.current &&
        template?.id !== "excerpt" &&
        template?.id !== "local-version"
      ) {
        setStatus(
          locale === "zh-CN"
            ? "请切换到编辑模式再新建"
            : "Switch to Edit to create a document",
        );
        return;
      }
      const index = untitledCounter.current++;
      const extension = kind === "markdown" ? "md" : "txt";
      const baseName = locale === "zh-CN" ? `未命名-${index}` : `Untitled-${index}`;
      const name = `${template ? `${template.title}-${index}` : baseName}.${extension}`;
      const path = `untitled://${name}`;
      const tabId = nextTabId();
      commitAction(
        openInNewTab(
          tabId,
          {
            path,
            text: template?.markdown ?? "",
            initialDirty: Boolean(template),
            diskMtimeMs: 0,
            mode: "normal",
            kind,
            language: kind === "markdown" ? "markdown" : "text",
          },
          true,
          createViewState({
            editorMode:
              kind === "markdown" && template?.id !== "local-version" ? "visual" : "source",
          }),
          groupId,
        ),
      );
      setEditorRevealForTab(tabId, null);
      setStatus(t("status.created", { name }));
      setMoreMenuVisible(false);
    },
    [commitAction, locale, nextTabId, setEditorRevealForTab, t],
  );

  const changeWorkspaceView = async (
    rootPath: string,
    preference: { showHidden: boolean } | { mode: TreeMode },
  ) => {
    const previous = workspaceHistoryRef.current;
    const mode = getWorkspaceTreeMode(previous, rootPath);
    const hidden = getWorkspaceShowHidden(previous, rootPath);
    const nextMode = "mode" in preference ? preference.mode : mode;
    const nextHidden = "showHidden" in preference ? preference.showHidden : hidden;
    if (mode === nextMode && hidden === nextHidden) return;
    const next =
      "mode" in preference
        ? setWorkspaceTreeMode(previous, rootPath, nextMode)
        : setWorkspaceShowHidden(previous, rootPath, nextHidden);
    workspaceHistoryRef.current = next;
    setWorkspaceHistory(next);
    // Both text views use the same nodes. Keep code available for quick open,
    // link resolution and session recovery even when the tree hides it.
    if (hidden === nextHidden && mode !== "all" && nextMode !== "all") return;
    const refresh = refreshWorkspaceFiles(rootPath);
    const request = workspaceVisibilityRequestsRef.current.get(rootPath);
    try {
      await refresh;
    } catch (error) {
      if (workspaceVisibilityRequestsRef.current.get(rootPath) !== request) return;
      const current = workspaceHistoryRef.current;
      const restored =
        "mode" in preference
          ? setWorkspaceTreeMode(current, rootPath, mode)
          : setWorkspaceShowHidden(current, rootPath, hidden);
      workspaceHistoryRef.current = restored;
      setWorkspaceHistory(restored);
      setStatus({ error: t("status.openFailed", { error: readableError(error) }) });
    }
  };

  const openSingleFile = useCallback(async () => {
    restoreCancelledRef.current = true;
    setBusy(true);
    try {
      const selection = await adapter.pickDocument();
      if (!selection) {
        setStatus(t("status.workspaceCancelled"));
        return;
      }
      await openDocument(selection.path, "newForeground");
    } catch (error) {
      setStatus({ error: t("status.openFailed", { error: readableError(error) }) });
    } finally {
      setBusy(false);
    }
  }, [adapter, openDocument, t]);

  const refreshWorkspaceContaining = useCallback(
    async (path: string) => {
      const owner = workspaces
        .filter((item) => path.startsWith(`${item.selection.path.replace(/\/$/u, "")}/`))
        .sort((left, right) => right.selection.path.length - left.selection.path.length)[0];
      if (!owner) return;
      try {
        await refreshWorkspaceFiles(owner.selection.path);
      } catch {
        // A successful save must not be reported as failed only because the tree refresh did.
      }
    },
    [refreshWorkspaceFiles, workspaces],
  );

  const revealInFileManager = useCallback(
    async (path: string) => {
      try {
        await adapter.revealInFileManager(path);
        setStatus(t("status.revealed", { name: fileName(path) }));
      } catch (error) {
        setStatus({ error: t("status.revealFailed", { error: readableError(error) }) });
      }
    },
    [adapter, t],
  );

  const [attachmentHint, setAttachmentHint] = useState(false);
  const hintTimer = useRef<number | undefined>(undefined);
  const hintAttachment = useCallback((visible: boolean) => {
    window.clearTimeout(hintTimer.current);
    if (!visible) {
      setAttachmentHint(false);
      return;
    }
    // Give a double click time to complete without flashing the hint.
    hintTimer.current = window.setTimeout(() => {
      setAttachmentHint(true);
      hintTimer.current = window.setTimeout(() => setAttachmentHint(false), 2200);
    }, 300);
  }, []);
  useEffect(() => {
    hintAttachment(false);
    return () => window.clearTimeout(hintTimer.current);
  }, [activeTab?.id, activeSession?.id, hintAttachment]);
  const openTreeAttachment = async (rootPath: string, node: WorkspaceNode) => {
    hintAttachment(false);
    if (node.kind === "image" && !(node.path.startsWith("/") && node.path.includes("\\"))) {
      // A filesystem path is literal, even if it contains #, % or ?.
      const ref = node.path
        .replaceAll("\\", "/")
        .split("/")
        .map((part, index) =>
          index === 0 && /^[a-z]:$/iu.test(part) ? part : encodeURIComponent(part),
        )
        .join("/");
      const image = imageReferenceFromLink(node.path, ref, node.name);
      if (image) {
        setVisual(image);
        return;
      }
    }
    if (node.kind === "office" && adapter.openWorkspaceAttachment) {
      try {
        await adapter.openWorkspaceAttachment(rootPath, node.path);
      } catch (error) {
        setStatus({ error: t("status.openFailed", { error: readableError(error) }) });
      }
      return;
    }
    await revealInFileManager(node.path);
  };

  const openFolderAsWorkspace = async (folder: WorkspaceSelection) => {
    if (await openWorkspace(folder)) {
      setSidebarMode("files");
      setSidebarCollapsed(false);
    }
  };

  const tabFileActions = (path: string) => {
    const folder = containingFolder(path);
    if (!folder) return [];
    const reveal = { label: t(revealLocationKey()), run: () => revealInFileManager(path) };
    if (workspaces.some(({ selection }) => pathIsAtOrBelow(path, selection.path))) {
      return [reveal];
    }
    return [
      reveal,
      {
        label: t("workspace.openContainingFolder"),
        disabled: busy,
        run: () => openFolderAsWorkspace(folder),
      },
    ];
  };

  const copyPath = useCallback(
    async (path: string) => {
      try {
        await copyText(path);
        setStatus(t("status.pathCopied", { path }));
      } catch (error) {
        setStatus({ error: t("status.pathCopyFailed", { error: readableError(error) }) });
      }
    },
    [t],
  );

  const createWorkspaceFile = useCallback(
    async (
      owner: WorkspaceSelection,
      directoryPath: string,
      requestedFileName: string,
      duplicate?: WorkspaceNode,
    ) => {
      const source = duplicate && appStateRef.current.sessions[duplicate.path];
      if (duplicate) {
        if (
          !adapter.duplicateWorkspaceFile ||
          source?.dirty ||
          source?.externalChange ||
          saveQueuesRef.current.size ||
          renameInFlight.current
        )
          throw new Error(
            locale === "zh-CN"
              ? "请先保存文件并解决外部更改"
              : "Save the file and resolve external changes first",
          );
        if (appStateRef.current.sessions[siblingPath(duplicate.path, requestedFileName)])
          throw new Error(t("workspace.renameConflict"));
      }
      setBusy(true);
      try {
        const created = duplicate
          ? await adapter.duplicateWorkspaceFile!(
              owner.path,
              duplicate.path,
              requestedFileName,
              source?.diskRevision,
            )
          : await adapter.createWorkspaceTextFile(
              owner.path,
              directoryPath,
              requestedFileName,
            );
        if (created.status === "blocked") {
          throw new Error(t("status.openFailedUtf8"));
        }
        const document = toOpenDocument(created);
        const tabId = nextTabId();
        dispatch(
          openInNewTab(
            tabId,
            document,
            true,
            createViewState({
              editorMode:
                created.documentKind === "text" || created.mode === "sourceOnly"
                  ? "source"
                  : "visual",
            }),
          ),
        );
        setEditorRevealForTab(tabId, null);
        activateWorkspace(owner.path);
        setWorkspaceHistory((current) =>
          activateRememberedWorkspace(
            rememberFile(current, {
              path: created.path,
              name: fileName(created.path),
            }),
            owner.path,
          ),
        );
        setStatus(t("status.workspaceFileCreated", { name: fileName(created.path) }));
        void refreshWorkspaceFiles(owner.path).catch(() => undefined);
      } catch (error) {
        setStatus({
          error: t("status.workspaceFileCreateFailed", { error: readableError(error) }),
        });
        if (duplicate && (error as { code?: string })?.code === "alreadyExists")
          throw new Error(t("workspace.renameConflict"));
        throw error;
      } finally {
        setBusy(false);
      }
    },
    [
      activateWorkspace,
      adapter,
      locale,
      refreshWorkspaceFiles,
      nextTabId,
      setEditorRevealForTab,
      t,
    ],
  );

  const createWorkspaceFolder = useCallback(
    async (owner: WorkspaceSelection, directoryPath: string, folderName: string) => {
      if (!adapter.createWorkspaceFolder) return;
      setBusy(true);
      try {
        await adapter.createWorkspaceFolder(owner.path, directoryPath, folderName);
        activateWorkspace(owner.path);
        setStatus(t("status.workspaceFolderCreated", { name: folderName }));
        // The folder already exists even if a subsequent tree refresh fails.
        void refreshWorkspaceFiles(owner.path).catch(() => undefined);
      } catch (error) {
        setStatus({
          error: t("status.workspaceFolderCreateFailed", { error: readableError(error) }),
        });
        throw error;
      } finally {
        setBusy(false);
      }
    },
    [activateWorkspace, adapter, refreshWorkspaceFiles, t],
  );

  const invalidateScheduledAutoSave = useCallback((documentId: string) => {
    const scheduled = autoSaveTimersRef.current.get(documentId);
    if (scheduled) {
      window.clearTimeout(scheduled.timer);
      autoSaveTimersRef.current.delete(documentId);
    }
    const nextGeneration = (autoSaveGenerationsRef.current.get(documentId) ?? 0) + 1;
    autoSaveGenerationsRef.current.set(documentId, nextGeneration);
  }, []);

  const renameWorkspaceEntry = async (
    owner: WorkspaceSelection,
    node: WorkspaceNode,
    name: string,
    destinationFolder?: string,
  ) => {
    const from = node.path;
    const to = destinationFolder
      ? destinationFolder.replace(/[/\\]$/u, "") +
        (from.includes("\\") && !from.startsWith("/") ? "\\" : "/") +
        node.name
      : siblingPath(from, name);
    const moveReady = () => {
      const current = appStateRef.current.sessions[from];
      const roots = workspacesRef.current;
      return (
        !!adapter.moveWorkspaceMarkdown &&
        node.kind === "markdown" &&
        !readingModeRef.current &&
        !current?.dirty &&
        !current?.externalChange &&
        !isActiveEditorSurface(composingEditors.current.get(from)) &&
        !appStateRef.current.sessions[to] &&
        roots.some((w) => w.selection.path === owner.path) &&
        !roots.some(
          (w) =>
            w.selection.path !== owner.path &&
            pathIsAtOrBelow(w.selection.path, owner.path) &&
            (pathIsAtOrBelow(to, w.selection.path) ||
              pathIsAtOrBelow(from, w.selection.path)),
        )
      );
    };
    if (destinationFolder && !moveReady())
      throw new Error(
        locale === "zh-CN"
          ? "请先保存，确认目标在同一工作区且没有冲突"
          : "Save first and check the destination workspace and conflicts",
      );
    const directory = node.kind === "directory";
    const extension = (value: string) => value.slice(value.lastIndexOf(".")).toLowerCase();
    const compatible =
      extension(name) === extension(node.name) ||
      (node.kind === "markdown" && /\.(md|markdown)$/iu.test(name));
    if (
      !name.trim() ||
      name === "." ||
      name === ".." ||
      /[/\\:\0]/u.test(name) ||
      (!directory && !compatible)
    )
      throw new Error(t("workspace.renameInvalid"));
    if (from === to) return from;
    if (workspacesRef.current.some((item) => pathIsAtOrBelow(item.selection.path, from)))
      throw new Error(t("workspace.renameRoot"));
    const sessions = Object.values(appStateRef.current.sessions);
    if (
      sessions.some(
        (session) =>
          pathIsAtOrBelow(session.path, to) && !pathIsAtOrBelow(session.path, from),
      )
    )
      throw new Error(t("workspace.renameConflict"));
    const affected = sessions.filter((session) => pathIsAtOrBelow(session.path, from));
    if (
      !adapter.renameWorkspaceEntry ||
      busy ||
      confirmationPendingRef.current ||
      imageSaveAsPendingRef.current ||
      renameInFlight.current ||
      saveQueuesRef.current.size ||
      affected.some((session) => session.externalChange)
    )
      throw new Error(t("workspace.renameBusy"));

    renameInFlight.current = true;
    renameGeneration.current++;
    recoveryRequest.current++;
    restoreCancelledRef.current = true;
    setBusy(true);
    const controller = new AbortController();
    let showFailures = false;
    try {
      const scanning = window.setTimeout(
        () => setRenamePrompt({ phase: "scanning", cancel: () => controller.abort() }),
        180,
      );
      const plan = await planReferences(
        adapter,
        workspacesRef.current,
        appStateRef.current,
        from,
        to,
        directory,
        controller.signal,
      )
        .catch(() => ({ files: [], skipped: 1, sourceRevision: undefined }))
        .finally(() => window.clearTimeout(scanning));
      if (controller.signal.aborted) return from;
      let selected: ReferenceFile[] = [];
      if (destinationFolder && !plan.sourceRevision)
        throw new Error(
          locale === "zh-CN"
            ? "未能核对原文件版本或文件过大，未移动"
            : "Cannot verify the source revision or file is too large",
        );
      if (destinationFolder || plan.files.length || plan.skipped) {
        const choice = await new Promise<ReferenceFile[] | null>((resolve) =>
          setRenamePrompt({
            phase: "review",
            name: destinationFolder
              ? to.slice(owner.path.length).replace(/^[/\\]/u, "")
              : name,
            moveFrom: destinationFolder ? node.relativePath : undefined,
            plan,
            resolve,
          }),
        );
        if (!choice) return from;
        selected = choice;
        setRenamePrompt(
          selected.length || destinationFolder
            ? {
                phase: "saving",
                moved: !!destinationFolder,
                rebasing: destinationFolder
                  ? selected.find((file) => file.path === from)
                  : undefined,
              }
            : null,
        );
      }
      if (
        saveQueuesRef.current.size ||
        affected.some((s) => appStateRef.current.sessions[s.id]?.externalChange)
      )
        throw new Error(t("workspace.renameBusy"));
      if (destinationFolder && !moveReady()) throw new Error(t("workspace.renameBusy"));
      const result = destinationFolder
        ? await adapter.moveWorkspaceMarkdown!(
            owner.path,
            from,
            destinationFolder,
            plan.sourceRevision!,
          )
        : await adapter.renameWorkspaceEntry(
            owner.path,
            from,
            name,
            directory,
            appStateRef.current.sessions[from]?.diskRevision ??
              selected.find((file) => file.path === from)?.revision,
          );
      for (const session of affected) invalidateScheduledAutoSave(session.id);
      const destination = result.path;
      commitAction({
        type: "workspace/rename",
        from,
        to: destination,
        diskRevision: result.diskRevision ?? undefined,
      });
      setWorkspaceHistory((current) => renamedHistory(current, from, destination));
      moveLayouts(from, destination);
      setSaveFailure((current) =>
        current
          ? {
              ...current,
              documentId: pathAfterRename(current.documentId, from, destination),
            }
          : null,
      );
      setMarks((current) =>
        current.map((m) => ({ ...m, path: pathAfterRename(m.path, from, destination) })),
      );
      closedFiles.current = closedFiles.current.map((entry) => ({
        ...entry,
        path: pathAfterRename(entry.path, from, destination),
      }));
      setFavorites((current) => [
        ...new Set(current.map((path) => pathAfterRename(path, from, destination))),
      ]);
      closeLocalPreview();
      if (!destinationFolder)
        setWorkspaces((current) =>
          current.map((item) => ({
            ...item,
            nodes: renamedNodes(item.nodes, from, destination),
          })),
        );
      for (const item of workspacesRef.current) {
        if (pathIsAtOrBelow(from, item.selection.path))
          void refreshWorkspaceFiles(item.selection.path).catch(() => undefined);
      }
      if (selected.length) {
        const failures = await updateReferences(
          adapter,
          selected,
          from,
          result,
          () => appStateRef.current,
          commitAction,
        ).catch(() => selected.map((file) => file.label));
        if (failures.length) {
          showFailures = true;
          setRenamePrompt({
            phase: "failed",
            moved: !!destinationFolder,
            paths: failures,
            close: () => setRenamePrompt(null),
          });
          setStatus(
            destinationFolder
              ? locale === "zh-CN"
                ? "已移动，部分链接未更新"
                : "Some links were not updated"
              : t("refs.failed"),
          );
        } else if (!destinationFolder)
          setStatus(t("refs.done", { name, count: selected.length }));
      } else if (!destinationFolder) setStatus(t("workspace.renamed", { name }));
      if (destinationFolder && !showFailures)
        setStatus((locale === "zh-CN" ? "已移至 " : "Moved to ") + destination);
      return destination;
    } catch (error) {
      const code =
        error && typeof error === "object" && "code" in error ? error.code : undefined;
      const message =
        code === "alreadyExists"
          ? t("workspace.renameConflict")
          : code === "invalidEntry"
            ? t("workspace.renameInvalid")
            : code === "externalChange"
              ? t("workspace.renameBusy")
              : readableError(error);
      setStatus(message);
      throw new Error(message);
    } finally {
      if (!showFailures) setRenamePrompt(null);
      renameInFlight.current = false;
      setBusy(false);
    }
  };

  const requestWorkspaceDelete = useCallback(
    (owner: WorkspaceSelection, node: WorkspaceNode) => {
      const state = appStateRef.current;
      const affectedDocumentIds = Object.values(state.sessions)
        .filter((session) => pathIsAtOrBelow(session.path, node.path))
        .map((session) => session.id);
      const dirtyPaths = affectedDocumentIds.flatMap((documentId) => {
        const session = state.sessions[documentId];
        return session?.dirty ? [session.path] : [];
      });
      setPendingWorkspaceDelete({
        owner,
        node,
        affectedDocumentIds,
        dirtyPaths,
      });
    },
    [],
  );

  const cancelWorkspaceDelete = useCallback(() => {
    if (busy) return;
    setPendingWorkspaceDelete(null);
  }, [busy]);

  const confirmWorkspaceDelete = useCallback(async () => {
    const pending = pendingWorkspaceDelete;
    if (!pending || busy) return;
    setBusy(true);
    try {
      await adapter.moveWorkspaceEntryToTrash(pending.owner.path, pending.node.path);
      setMarks((current) =>
        current.filter((m) => !pathIsAtOrBelow(m.path, pending.node.path)),
      );
      closedFiles.current = closedFiles.current.filter(
        (entry) => !pathIsAtOrBelow(entry.path, pending.node.path),
      );
      setHasClosedFiles(closedFiles.current.length > 0);
      for (const documentId of pending.affectedDocumentIds) {
        invalidateScheduledAutoSave(documentId);
      }
      if (pending.affectedDocumentIds.length > 0) {
        const action = discardDocuments(pending.affectedDocumentIds);
        appStateRef.current = appStateReducer(appStateRef.current, action);
        dispatch(action);
      }
      setEditorReveals((current) =>
        Object.fromEntries(
          Object.entries(current).filter(
            ([, reveal]) => !pending.affectedDocumentIds.includes(reveal.documentId),
          ),
        ),
      );
      setCodeTargetLines((current) =>
        Object.fromEntries(
          Object.entries(current).filter(([tabId]) =>
            Boolean(appStateRef.current.tabs[tabId]),
          ),
        ),
      );
      setLocalPreview((current) =>
        current?.preview && pathIsAtOrBelow(current.preview.path, pending.node.path)
          ? null
          : current,
      );
      setWorkspaces((current) =>
        current.map((item) =>
          item.selection.path === pending.owner.path
            ? {
                ...item,
                nodes: withoutWorkspaceEntry(item.nodes, pending.node.path),
              }
            : item,
        ),
      );
      try {
        await refreshWorkspaceFiles(pending.owner.path);
      } catch {
        // The item is already in Trash; keep the local tree update if refresh fails.
      }
      setPendingWorkspaceDelete(null);
      setStatus(t("status.workspaceEntryTrashed", { name: pending.node.name }));
    } catch (error) {
      setPendingWorkspaceDelete(null);
      setStatus(
        t("status.workspaceEntryTrashFailed", {
          name: pending.node.name,
          error: readableError(error),
        }),
      );
    } finally {
      setBusy(false);
    }
  }, [
    adapter,
    busy,
    invalidateScheduledAutoSave,
    refreshWorkspaceFiles,
    pendingWorkspaceDelete,
    t,
  ]);

  const enqueueDocumentSave = useCallback(function enqueueDocumentSave<T>(
    documentId: string,
    operation: () => Promise<T>,
  ): Promise<T> {
    const queues = saveQueuesRef.current;
    const previous = queues.get(documentId) ?? Promise.resolve();
    const completed = previous.then(operation);
    const tail = completed.then(
      () => undefined,
      () => undefined,
    );
    queues.set(documentId, tail);
    void tail.then(() => {
      if (queues.get(documentId) === tail) queues.delete(documentId);
    });
    return completed;
  }, []);

  const externalSyncRef = useRef<{
    running: boolean;
    pending: Set<string> | null | undefined;
    disposed: boolean;
  }>({ running: false, pending: undefined, disposed: false });
  useEffect(() => {
    const sync = externalSyncRef.current;
    sync.disposed = false;
    return () => {
      sync.disposed = true;
      sync.pending = undefined;
    };
  }, []);

  const synchronizeFileSystem = useCallback(
    async (paths: readonly string[] | null) => {
      const sync = externalSyncRef.current;
      if (sync.disposed) return;
      sync.pending =
        paths === null || sync.pending === null
          ? null
          : new Set([...(sync.pending ?? []), ...paths]);
      if (sync.running) return;
      sync.running = true;
      try {
        while (sync.pending !== undefined && !sync.disposed) {
          const changed = sync.pending;
          sync.pending = undefined;
          // Only roots affected by an event are relisted; focus/fallback checks use all.
          const affected = workspacesRef.current.filter(
            ({ selection }) =>
              !changed ||
              [...changed].some(
                (path) =>
                  pathIsAtOrBelow(path, selection.path) ||
                  pathIsAtOrBelow(selection.path, path),
              ),
          );
          // The metadata check is independent of directory enumeration.
          // Keep at most one batch of each in flight even on slow volumes.
          const refreshTrees = Promise.all(
            affected.map(async ({ selection }) => {
              const refresh = refreshWorkspaceFiles(selection.path);
              const request = workspaceVisibilityRequestsRef.current.get(selection.path);
              try {
                await refresh;
              } catch {
                if (
                  sync.disposed ||
                  workspaceVisibilityRequestsRef.current.get(selection.path) !== request ||
                  !workspacesRef.current.some(
                    (item) => item.selection.path === selection.path,
                  )
                )
                  return;
                setWorkspaces((current) =>
                  current.map((item) =>
                    item.selection.path === selection.path ? { ...item, nodes: [] } : item,
                  ),
                );
                setStatus(
                  translateRef.current("external.workspaceUnavailable", {
                    name: selection.name,
                  }),
                );
              }
            }),
          );
          if (sync.disposed) break;
          try {
            await synchronizeDocuments({
              adapter,
              getState: () => appStateRef.current,
              commit: (action) => {
                if (!sync.disposed) commitAction(action);
              },
              isSaving: (id) =>
                sync.disposed ||
                renameInFlight.current ||
                saveQueuesRef.current.has(id) ||
                isActiveEditorSurface(composingEditors.current.get(id)),
              onNotice: (session, kind) => {
                if (!sync.disposed)
                  setStatus(
                    translateRef.current(
                      kind === "reloaded"
                        ? "external.reloadedStatus"
                        : "external.changedStatus",
                      { name: fileName(session.path) },
                    ),
                  );
              },
            });
          } catch {
            if (!sync.disposed) setStatus(translateRef.current("external.watchFailed"));
          } finally {
            await refreshTrees;
          }
        }
      } finally {
        sync.running = false;
      }
    },
    [adapter, commitAction, refreshWorkspaceFiles],
  );

  useFileSystemChanges({
    adapter,
    workspaceRoots: workspaces.map(({ selection }) => selection.path),
    documentPaths: referencedFilePaths(appState),
    onChange: (paths) => {
      void synchronizeFileSystem(paths);
    },
    onError: () => setStatus(translateRef.current("external.watchFailed")),
  });

  const reportExternalSaveConflict = useCallback(
    (documentId: string, error: unknown) => {
      if (
        typeof error !== "object" ||
        error === null ||
        !("code" in error) ||
        error.code !== "externalChange"
      )
        return false;
      commitAction(markDocumentExternalChange(documentId, { status: "modified" }));
      setStatus(t("external.changedStatus", { name: fileName(documentId) }));
      // The caller can observe a rejected save before its queue tail has
      // been removed. Inspect afterwards or isSaving will skip the conflict.
      const tail = saveQueuesRef.current.get(documentId);
      if (tail) void tail.then(() => synchronizeFileSystem([]));
      else void synchronizeFileSystem([]);
      return true;
    },
    [commitAction, synchronizeFileSystem, t],
  );

  const saveActiveDocument = useCallback(
    async (forceSaveAs = false, targetDocumentId?: string) => {
      if (renameInFlight.current) return;
      const currentState = appStateRef.current;
      const tab = selectActiveTab(currentState);
      const session = targetDocumentId
        ? currentState.sessions[targetDocumentId]
        : tab
          ? selectCurrentSession(currentState, tab.id)
          : undefined;
      if (!session) return;

      if (
        !session.dirty &&
        !forceSaveAs &&
        (readingModeRef.current ||
          (!isUntitledPath(session.path) && !saveQueuesRef.current.has(session.id)))
      )
        return;

      if (!forceSaveAs && session.externalChange) {
        setStatus(t("external.changedStatus", { name: fileName(session.path) }));
        return;
      }

      const stillOwned = captureDocumentOwnership(currentState, session.id);

      invalidateScheduledAutoSave(session.id);
      setSaveFailure(null);
      setStatus(t("status.saving", { name: fileName(session.path) }));
      try {
        if (forceSaveAs || isUntitledPath(session.path)) {
          const savedText = session.text;
          const saveState = appStateRef.current;
          const referenced = referencedDocumentIds(saveState);
          const excludedPaths = Object.values(saveState.sessions)
            .filter(
              (candidate) =>
                candidate.id !== session.id &&
                referenced.has(candidate.id) &&
                !isUntitledPath(candidate.path),
            )
            .map((candidate) => candidate.path);
          const saveAsResult = await enqueueDocumentSave(session.id, async () => {
            if (!stillOwned(appStateRef.current)) return null;
            const saved = await adapter.saveDocumentAs(
              fileName(session.path),
              savedText,
              excludedPaths,
            );
            if (!saved) return null;
            const latestState = appStateRef.current;
            if (
              saved.path !== session.id &&
              referencedDocumentIds(latestState).has(saved.path)
            ) {
              throw new Error(
                locale === "zh-CN"
                  ? "目标文件已经在另一个标签页中打开"
                  : "The destination is already open in another tab",
              );
            }

            const reopened = await adapter.openDocument(saved.path);
            const relocated: OpenDocument =
              reopened.status === "editable"
                ? { ...toOpenDocument(reopened), diskMtimeMs: Date.now() }
                : {
                    path: saved.path,
                    text: savedText,
                    diskMtimeMs: Date.now(),
                    mode: "sourceOnly",
                    kind: /\.(?:md|markdown)$/iu.test(saved.path) ? "markdown" : "text",
                    language: session.language,
                  };
            return { relocated: { ...relocated, diskRevision: saved.diskRevision }, saved };
          });
          if (!saveAsResult) {
            setStatus(t("status.saveCancelled"));
            return;
          }
          const owned = stillOwned(appStateRef.current);
          if (owned) {
            commitAction(relocateDocument(session.id, saveAsResult.relocated, savedText));
            setFavorites((current) =>
              relocateFavorite(current, session.path, saveAsResult.saved.path),
            );
          }
          setSaveFailure(null);
          setWorkspaceHistory((current) =>
            rememberFile(current, {
              path: saveAsResult.saved.path,
              name: fileName(saveAsResult.saved.path),
            }),
          );
          await refreshWorkspaceContaining(saveAsResult.saved.path);
          setStatus(t("status.saved", { name: fileName(saveAsResult.saved.path) }));
          return owned ? saveAsResult.saved.path : undefined;
        }

        const savedText = session.text;
        await enqueueDocumentSave(session.id, async () => {
          if (!stillOwned(appStateRef.current)) return;
          const latest = appStateRef.current.sessions[session.id];
          if (!latest || latest.externalChange) throw { code: "externalChange" };
          if ((latest.dirty ? latest.savedText : latest.text) === savedText) return;
          const saved =
            latest.diskRevision === undefined
              ? await adapter.saveDocument(session.path, savedText)
              : await adapter.saveDocument(session.path, savedText, latest.diskRevision);
          if (adapter.kind === "tauri")
            void rememberPrevious(latest).catch(() => setVersionWarning(true));
          if (stillOwned(appStateRef.current))
            commitAction(
              markDocumentSaved(session.id, savedText, Date.now(), saved.diskRevision),
            );
        });
        setSaveFailure(null);
        setStatus(t("status.saved", { name: fileName(session.path) }));
      } catch (error) {
        if (!stillOwned(appStateRef.current)) return;
        if (reportExternalSaveConflict(session.id, error)) return;
        setSaveFailure({ documentId: session.id, error: readableError(error) });
        setStatus(t("status.saveFailed", { error: readableError(error) }));
      }
    },
    [
      adapter,
      commitAction,
      enqueueDocumentSave,
      invalidateScheduledAutoSave,
      locale,
      refreshWorkspaceContaining,
      reportExternalSaveConflict,
      t,
    ],
  );

  const autoSaveDocument = useCallback(
    async (documentId: string, expectedText: string, generation: number) => {
      if (renameInFlight.current) return;
      const stillOwned = captureDocumentOwnership(appStateRef.current, documentId);
      const session = appStateRef.current.sessions[documentId];
      if (
        !session?.dirty ||
        !stillOwned(appStateRef.current) ||
        session.externalChange ||
        isUntitledPath(session.path) ||
        session.text !== expectedText ||
        autoSaveGenerationsRef.current.get(documentId) !== generation
      ) {
        return;
      }
      try {
        const saved = await enqueueDocumentSave(documentId, async () => {
          const latest = appStateRef.current.sessions[documentId];
          if (
            !latest?.dirty ||
            !stillOwned(appStateRef.current) ||
            latest.externalChange ||
            isUntitledPath(latest.path) ||
            latest.text !== expectedText ||
            autoSaveGenerationsRef.current.get(documentId) !== generation
          ) {
            return false;
          }
          const result =
            latest.diskRevision === undefined
              ? await adapter.saveDocument(latest.path, expectedText)
              : await adapter.saveDocument(latest.path, expectedText, latest.diskRevision);
          if (adapter.kind === "tauri")
            void rememberPrevious(latest).catch(() => setVersionWarning(true));
          if (stillOwned(appStateRef.current))
            commitAction(
              markDocumentSaved(session.id, expectedText, Date.now(), result.diskRevision),
            );
          return true;
        });
        if (!saved) return;
        if (autoSaveGenerationsRef.current.get(documentId) !== generation) return;
        setSaveFailure((current) => (current?.documentId === documentId ? null : current));
        setStatus(t("status.autoSaved", { name: fileName(session.path) }));
      } catch (error) {
        if (!stillOwned(appStateRef.current)) return;
        if (reportExternalSaveConflict(documentId, error)) return;
        if (autoSaveGenerationsRef.current.get(documentId) !== generation) return;
        setSaveFailure({ documentId, error: readableError(error) });
        setStatus(t("status.saveFailed", { error: readableError(error) }));
      }
    },
    [adapter, commitAction, enqueueDocumentSave, reportExternalSaveConflict, t],
  );

  const resolveExternalChange = useCallback(
    async (documentId: string, overwrite: boolean) => {
      const stillOwned = captureDocumentOwnership(appStateRef.current, documentId);
      const session = appStateRef.current.sessions[documentId];
      if (
        !session?.externalChange ||
        !referencedDocumentIds(appStateRef.current).has(documentId)
      )
        return;
      invalidateScheduledAutoSave(documentId);
      try {
        if (overwrite) {
          const revision = session.externalChange.revision;
          if (!revision || session.externalChange.status !== "modified") return;
          await enqueueDocumentSave(documentId, async () => {
            if (!stillOwned(appStateRef.current)) return;
            const latest = appStateRef.current.sessions[documentId];
            if (
              !latest ||
              latest.text !== session.text ||
              latest.externalChange?.revision !== revision
            ) {
              setStatus(t("external.retry"));
              return;
            }
            const saved = await adapter.saveDocument(session.path, session.text, revision);
            if (stillOwned(appStateRef.current))
              commitAction(
                markDocumentSaved(documentId, session.text, Date.now(), saved.diskRevision),
              );
            setSaveFailure(null);
            setStatus(t("status.saved", { name: fileName(session.path) }));
          });
          return;
        }
        // Capture the consented buffer before awaiting I/O; later edits win.
        const result = await adapter.openDocument(session.path);
        const latest = appStateRef.current.sessions[documentId];
        if (
          !latest ||
          !stillOwned(appStateRef.current) ||
          latest.text !== session.text ||
          latest.diskRevision !== session.diskRevision ||
          saveQueuesRef.current.has(documentId)
        ) {
          setStatus(t("external.retry"));
          return;
        }
        if (result.status !== "editable") {
          commitAction(
            markDocumentExternalChange(documentId, {
              status: "blocked",
              revision: session.externalChange.revision,
            }),
          );
          return;
        }
        commitAction(
          reloadDocument(
            documentId,
            toOpenDocument(result),
            session.text,
            session.diskRevision,
            true,
          ),
        );
        setSaveFailure(null);
        setStatus(t("external.reloadedStatus", { name: fileName(session.path) }));
      } catch (error) {
        if (!stillOwned(appStateRef.current)) return;
        if (reportExternalSaveConflict(documentId, error)) return;
        setSaveFailure({ documentId, error: readableError(error) });
        setStatus(t("external.retry"));
        void synchronizeFileSystem([]);
      }
    },
    [
      adapter,
      commitAction,
      enqueueDocumentSave,
      invalidateScheduledAutoSave,
      reportExternalSaveConflict,
      synchronizeFileSystem,
      t,
    ],
  );

  const syncAutoSave = useCallback(() => {
    const timers = autoSaveTimersRef.current;
    const composing = composingEditors.current;
    for (const [id, target] of composing) {
      if (
        !isActiveEditorSurface(target) ||
        target.closest<HTMLElement>(".external-document-view")?.dataset.session !== id
      )
        composing.delete(id);
    }
    if (settings.autoSaveMode !== "afterDelay" || renameInFlight.current) {
      const documentIds = new Set([
        ...timers.keys(),
        ...autoSaveGenerationsRef.current.keys(),
      ]);
      for (const documentId of documentIds) invalidateScheduledAutoSave(documentId);
      return;
    }

    const state = appStateRef.current;
    const referenced = referencedDocumentIds(state);
    const eligible = new Set<string>();
    const delayMs = settings.autoSaveDelaySeconds * 1000;
    for (const documentId of referenced) {
      const session = state.sessions[documentId];
      if (
        !session?.dirty ||
        composing.has(documentId) ||
        session.externalChange ||
        isUntitledPath(session.path)
      )
        continue;
      eligible.add(documentId);
      const existing = timers.get(documentId);
      if (existing?.text === session.text && existing.delayMs === delayMs) continue;
      if (existing) window.clearTimeout(existing.timer);
      const text = session.text;
      const generation = (autoSaveGenerationsRef.current.get(documentId) ?? 0) + 1;
      autoSaveGenerationsRef.current.set(documentId, generation);
      const timer = window.setTimeout(() => {
        void autoSaveDocument(documentId, text, generation).finally(() => {
          if (timers.get(documentId)?.generation === generation) {
            timers.delete(documentId);
          }
        });
      }, delayMs);
      timers.set(documentId, { delayMs, generation, text, timer });
    }

    for (const [documentId] of timers) {
      if (eligible.has(documentId)) continue;
      invalidateScheduledAutoSave(documentId);
    }
  }, [
    autoSaveDocument,
    invalidateScheduledAutoSave,
    settings.autoSaveDelaySeconds,
    settings.autoSaveMode,
  ]);
  useEffect(syncAutoSave, [appState, busy, syncAutoSave]);

  useEffect(
    () => () => {
      const documentIds = new Set([
        ...autoSaveTimersRef.current.keys(),
        ...autoSaveGenerationsRef.current.keys(),
      ]);
      for (const documentId of documentIds) {
        invalidateScheduledAutoSave(documentId);
      }
      autoSaveTimersRef.current.clear();
    },
    [invalidateScheduledAutoSave],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      if (contextMenu.open) return;
      // Plain typing never runs a window command. Avoid searching a long
      // editor's DOM for modals on every unmodified key.
      if (event.key !== "Escape" && !event.metaKey && !event.ctrlKey) return;
      if (
        confirmationPendingRef.current ||
        imageSaveAsPendingRef.current ||
        hasImageReferenceDialog()
      ) {
        if (
          (event.metaKey || event.ctrlKey) &&
          ["s", "n", "o", "k", "f", ",", "/", "w", "q"].includes(event.key.toLowerCase())
        ) {
          event.preventDefault();
          event.stopPropagation();
        }
        return;
      }
      if (event.key === "Escape") {
        if (workspaceTrigger.current?.getAttribute("aria-expanded") === "true") {
          setWorkspaceMenuVisible(false);
          workspaceTrigger.current.focus({ preventScroll: true });
          event.preventDefault();
          return;
        }
        // The quick-open input restores its invoker without moving the document.
        if (
          quickOpenVisible &&
          event.target instanceof Element &&
          event.target.closest(".quick-open")
        )
          return;
        if (event.target instanceof Element && event.target.closest(".menu-branch__items"))
          return;
        if (
          event.target instanceof HTMLInputElement &&
          event.target.closest(".more-filter") &&
          event.target.value
        )
          return;
        if (moreActionsButtonRef.current?.getAttribute("aria-expanded") === "true") {
          const expanded =
            moreActionsButtonRef.current.parentElement?.querySelector<HTMLButtonElement>(
              '.menu-branch > button[aria-expanded="true"]',
            );
          if (expanded) {
            event.preventDefault();
            expanded.click();
            expanded.focus({ preventScroll: true });
            return;
          }
          setMoreMenuVisible(false);
          moreActionsButtonRef.current.focus({ preventScroll: true });
          event.preventDefault();
          return;
        }
        if (
          focusMode &&
          !document.querySelector(
            '[aria-modal="true"], .page-find:not([data-parked-visual] *), [role="menu"]',
          ) &&
          !quickOpenVisible &&
          !localPreview
        )
          setFocusMode(false);
        setQuickOpenVisible(false);
        setMoreMenuVisible(false);
        setWorkspaceMenuVisible(false);
        closeLocalPreview();
      }
      // Dialogs own their keyboard, including shortcut recording fields.
      if (document.querySelector('[aria-modal="true"]') || quickOpenVisible) return;
      if (
        event.target instanceof Element &&
        event.target.closest(".more-actions-panel") &&
        hasPlatformModifier(event) &&
        !event.altKey &&
        (event.shiftKey
          ? ["t", "f", "o", "s"]
          : ["k", "o", "f", ",", "/", "s", "n"]
        ).includes(event.key.toLowerCase())
      )
        setMoreMenuVisible(false);
      if (matchesShortcut(event, "Mod+Shift+Enter")) {
        event.preventDefault();
        setFocusMode((current) => !current);
        setMoreMenuVisible(false);
        setWorkspaceMenuVisible(false);
        closeContextMenu();
        return;
      }
      if (!hasPlatformModifier(event) || event.altKey) return;
      if (event.shiftKey && event.key.toLowerCase() === "t") {
        event.preventDefault();
        if (!event.repeat) reopenClosed();
        return;
      }
      if (event.key.toLowerCase() === "f") {
        event.preventDefault();
        event.stopPropagation();
        if (!settingsVisible && !quickOpenVisible && !visual) {
          if (event.shiftKey) showWorkspaceSearch();
          else findInActivePage();
        }
        return;
      }
      if (event.key.toLowerCase() === "s") {
        event.preventDefault();
        const tab = selectActiveTab(appStateRef.current);
        if (
          tab &&
          event.target instanceof Element &&
          event.target.closest(".ProseMirror,.cm-content")
        ) {
          // This capture listener runs before ProseMirror flushes pending
          // native DOM input on keydown. Let that transaction reach the session
          // before checking dirty, without retargeting a newly selected tab.
          const id = tab.current.documentId;
          const instance = appStateRef.current.sessions[id]?.editorKey;
          queueMicrotask(() => {
            const state = appStateRef.current;
            const current = selectActiveTab(state);
            if (
              current?.id === tab.id &&
              current.current.documentId === id &&
              state.sessions[id]?.editorKey === instance &&
              !isActiveEditorSurface(composingEditors.current.get(id)) &&
              !nativeCloseCommittedRef.current &&
              !confirmationPendingRef.current
            )
              void saveActiveDocument(event.shiftKey, id);
          });
        } else void saveActiveDocument(event.shiftKey);
      }
      if (!event.shiftKey && event.key.toLowerCase() === "n") {
        event.preventDefault();
        newDocument("markdown");
      }
      if (event.key.toLowerCase() === "o") {
        event.preventDefault();
        if (event.shiftKey) void openWorkspace();
        else void openSingleFile();
      }
      if (!event.shiftKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (
          workspaces.length > 0 ||
          appStateRef.current.tabOrder.length ||
          workspaceHistoryRef.current.recentFiles.length
        )
          openGlobalQuick();
        else void openWorkspace();
      }
      if (!event.shiftKey && event.key === ",") {
        event.preventDefault();
        setSettingsPage("default");
      }
      if (!event.shiftKey && event.key === "/" && activeTab) {
        event.preventDefault();
        event.stopPropagation();
        if (readingModeRef.current) return;
        const currentState = appStateRef.current;
        const tab = selectActiveTab(currentState);
        const session = tab ? selectCurrentSession(currentState, tab.id) : undefined;
        if (!tab || session?.mode === "sourceOnly" || session?.kind === "text") return;
        const nextMode = tab.current.view.editorMode === "visual" ? "source" : "visual";
        dispatch(
          updateView(
            tab.id,
            createViewState({ ...tab.current.view, editorMode: nextMode }),
          ),
        );
        setStatus(
          nextMode === "visual" ? t("status.switchedVisual") : t("status.switchedSource"),
        );
      }
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [
    activeTab,
    contextMenu.open,
    focusMode,
    localPreview,
    closeContextMenu,
    closeLocalPreview,
    openGlobalQuick,
    reopenClosed,
    findInActivePage,
    showWorkspaceSearch,
    settingsVisible,
    quickOpenVisible,
    visual,
    newDocument,
    openSingleFile,
    openWorkspace,
    saveActiveDocument,
    t,
    workspaces.length,
  ]);

  const switchEditorMode = useCallback(
    (nextMode: "visual" | "source") => {
      if (readingModeRef.current) return;
      const currentState = appStateRef.current;
      const tab = selectActiveTab(currentState);
      const session = tab ? selectCurrentSession(currentState, tab.id) : undefined;
      if (
        !tab ||
        !session ||
        session.kind === "text" ||
        (session.mode === "sourceOnly" && nextMode === "visual")
      ) {
        return;
      }
      dispatch(
        updateView(tab.id, createViewState({ ...tab.current.view, editorMode: nextMode })),
      );
      setStatus(
        nextMode === "visual" ? t("status.switchedVisual") : t("status.switchedSource"),
      );
    },
    [t],
  );

  const toggleTabLock = (id: string) => {
    const tab = appStateRef.current.tabs[id];
    if (!tab || isActiveEditorSurface(composingEditors.current.get(tab.current.documentId)))
      return;
    const next = new Set(locksRef.current);
    if (!next.delete(id)) {
      next.add(id);
      if (tab.preview) commitAction(keepTabOpen(id));
      imagePasteRequestsRef.current.delete(id);
      setImageInsertRequests((current) => {
        const copy = { ...current };
        delete copy[id];
        return copy;
      });
    }
    locksRef.current = next;
    setLocks(next);
    closeContextMenu();
    setStatus(
      next.has(id)
        ? zh
          ? "仅此标签只读"
          : "Only this tab is locked"
        : zh
          ? "已解除标签只读"
          : "Tab unlocked",
    );
  };
  const switchReadingMode = (next: boolean) => {
    if (readingModeRef.current === next) return;
    readingModeRef.current = next;
    setReadingMode(next);
    closeContextMenu();
    setMoreMenuVisible(false);
    if (next) {
      // A delayed clipboard result must not become a new edit after unlocking.
      imagePasteRequestsRef.current.clear();
      setImageInsertRequests({});
    }
  };

  useEffect(() => {
    if (!adapter.listenNativeMenuAction) return undefined;
    let disposed = false;
    let dispose: (() => void) | undefined;
    void adapter
      .listenNativeMenuAction((actionId) => {
        if (
          confirmationPendingRef.current ||
          imageSaveAsPendingRef.current ||
          hasImageReferenceDialog() ||
          document.querySelector('[aria-modal="true"]')
        )
          return;
        switch (actionId) {
          case "file.new":
            newDocument("markdown");
            break;
          case "file.open":
            void openSingleFile();
            break;
          case "workspace.open":
            void openWorkspace();
            break;
          case "file.save":
            void saveActiveDocument();
            break;
          case "file.saveAs":
            void saveActiveDocument(true);
            break;
          case "file.exportHtml":
            setExportFormat("html");
            break;
          case "file.exportPdf":
            if (getPlatform() === "mac") setExportFormat("pdf");
            break;
          case "file.newTemplate":
            setTemplateVisible(true);
            break;
          case "view.toggleFocus":
            setFocusMode((current) => !current);
            break;
          case "edit.findWorkspace":
            showWorkspaceSearch();
            break;
          case "file.reveal": {
            const state = appStateRef.current;
            const tab = selectActiveTab(state);
            const session = tab ? selectCurrentSession(state, tab.id) : undefined;
            if (session && !isUntitledPath(session.path)) {
              void revealInFileManager(session.path);
            } else {
              setStatus(t("status.revealUnavailable"));
            }
            break;
          }
          case "app.settings":
            setSettingsPage("default");
            break;
          case "view.toggleSource": {
            const state = appStateRef.current;
            const tab = selectActiveTab(state);
            if (!tab) break;
            switchEditorMode(
              tab.current.view.editorMode === "visual" ? "source" : "visual",
            );
            break;
          }
          case "view.toggleSidebar":
            setSidebarCollapsed((collapsed) => !collapsed);
            break;
          case "window.close":
          case "app.quit":
            requestNativeWindowClose();
            break;
          case "help.open":
            openHelp();
            break;
          case "app.about":
            openAbout();
            break;
          case "edit.find":
            findInActivePage();
            break;
        }
      })
      .then((unlisten) => {
        if (disposed) unlisten();
        else dispose = unlisten;
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
      dispose?.();
    };
  }, [
    adapter,
    showWorkspaceSearch,
    findInActivePage,
    newDocument,
    openSingleFile,
    openWorkspace,
    requestNativeWindowClose,
    openAbout,
    openHelp,
    revealInFileManager,
    saveActiveDocument,
    switchEditorMode,
    t,
  ]);

  const commitTabClose = useCallback(
    (tabId: string) => {
      const state = appStateRef.current;
      setEditorRevealForTab(tabId, null);
      closeLocalPreview();
      if (state.tabOrder.length === 1) {
        setStatus(t("status.ready"));
      }
      const group = state.editorGroups.find((item) => item.activeTabId === tabId);
      const closed = state.tabs[tabId]?.current;
      const next = commitAction(closeTabAction(tabId));
      if (closed && !next.tabs[tabId] && !isUntitledPath(closed.path)) {
        setHasClosedFiles(true);
        closedFiles.current.unshift({
          path: closed.path,
          view: { ...closed.view },
          groupId: selectTabGroupId(state, tabId) ?? undefined,
        });
        closedFiles.current.length = Math.min(closedFiles.current.length, 20);
      }
      if (group) {
        const target = next.editorGroups.find((item) => item.id === group.id)?.activeTabId;
        if (target) scheduleTabView(next, group.id, target);
        else if (lastTabSwitch.current.groupId === group.id) {
          lastTabSwitch.current = { groupId: "", at: -Infinity };
          setPendingTab(null);
        }
      }
    },
    [closeLocalPreview, commitAction, scheduleTabView, setEditorRevealForTab, t],
  );

  const finishCloseRequest = useCallback(
    (request: PendingCloseRequest) => {
      setPendingCloseRequest(null);
      setCloseSaveError(null);
      if (request.kind === "window") destroyNativeWindow();
      else for (const tabId of request.tabIds) commitTabClose(tabId);
    },
    [commitTabClose, destroyNativeWindow],
  );

  const requestTabClose = useCallback(
    function closeTabs(tabIds: readonly string[]) {
      if (
        renameInFlight.current ||
        confirmationPendingRef.current ||
        closeSaveRunningRef.current
      )
        return;
      const request: PendingCloseRequest = {
        kind: "tabs",
        tabIds,
        discardedTexts: new Map(),
      };
      setCloseSaveError(null);
      const state = appStateRef.current;
      const pending = pendingCleanWrites(state, tabIds, saveQueuesRef.current);
      if (pending.length) {
        void Promise.all(pending).then(() => {
          if (
            !externalSyncRef.current.disposed &&
            tabIds.every(
              (id) =>
                appStateRef.current.tabs[id]?.current.documentId ===
                state.tabs[id]?.current.documentId,
            )
          )
            closeTabs(tabIds);
        });
      } else if (closingDirtyDocumentIds(state, request).length) {
        setPendingCloseRequest(request);
      } else finishCloseRequest(request);
    },
    [finishCloseRequest],
  );

  const cancelPendingClose = useCallback(() => {
    if (closeSaveRunningRef.current) return;
    setPendingCloseRequest(null);
    setCloseSaveError(null);
  }, []);

  const confirmPendingClose = useCallback(() => {
    if (pendingCloseRequest && !closeSaveRunningRef.current)
      finishCloseRequest(pendingCloseRequest);
  }, [finishCloseRequest, pendingCloseRequest]);

  const discardPendingCloseOne = useCallback(() => {
    if (!pendingCloseRequest || closeSaveRunningRef.current) return;
    const state = appStateRef.current;
    const id = closingDirtyDocumentIds(state, pendingCloseRequest)[0];
    const discardedTexts = new Map(pendingCloseRequest.discardedTexts);
    const session = id ? state.sessions[id] : undefined;
    if (session) discardedTexts.set(session.id, session.text);
    const next = { ...pendingCloseRequest, discardedTexts };
    setCloseSaveError(null);
    if (closingDirtyDocumentIds(state, next).length === 0) finishCloseRequest(next);
    else setPendingCloseRequest(next);
  }, [finishCloseRequest, pendingCloseRequest]);

  const savePendingClose = useCallback(
    async (all: boolean) => {
      const request = pendingCloseRequest;
      if (!request || closeSaveRunningRef.current) return;
      closeSaveRunningRef.current = true;
      setCloseSaveBusy(true);
      setCloseSaveError(null);
      try {
        do {
          const id = closingDirtyDocumentIds(appStateRef.current, request)[0];
          if (!id) break;
          const savedId = await saveActiveDocument(false, id);
          if (externalSyncRef.current.disposed) return;
          // Save As may migrate the ID. Cancellation, errors and later edits
          // must all keep the entire requested set of tabs open.
          const session = appStateRef.current.sessions[savedId ?? id];
          if (!session || session.dirty) {
            setCloseSaveError(t("closeConfirm.saveIncomplete"));
            return;
          }
        } while (all);
        if (closingDirtyDocumentIds(appStateRef.current, request).length === 0)
          finishCloseRequest(request);
      } finally {
        closeSaveRunningRef.current = false;
        if (!externalSyncRef.current.disposed) setCloseSaveBusy(false);
      }
    },
    [finishCloseRequest, pendingCloseRequest, saveActiveDocument, t],
  );

  const loadLocalPreview = async (
    reference: string,
    left: number,
    top: number,
    documentPath = activeSession?.path,
    sourceGroupId = appStateRef.current.activeEditorGroupId,
  ) => {
    if (!documentPath) return;
    const requestId = ++localPreviewRequestRef.current;
    setLocalPreview({ reference, sourceGroupId, left, top, loading: true });
    try {
      const preview = await adapter.previewLocalFile(reference, documentPath);
      if (localPreviewRequestRef.current !== requestId) return;
      setLocalPreview({ reference, sourceGroupId, left, top, loading: false, preview });
    } catch (error) {
      if (localPreviewRequestRef.current !== requestId) return;
      setLocalPreview({
        reference,
        sourceGroupId,
        left,
        top,
        loading: false,
        error: readableError(error),
      });
    }
  };

  const rightOpenGuard = (sourceGroupId: string) => {
    const initial = appStateRef.current;
    const sourceIndex = initial.editorGroups.findIndex(
      (group) => group.id === sourceGroupId,
    );
    const sourceTabId = initial.editorGroups[sourceIndex]?.activeTabId;
    const sourcePath = sourceTabId ? initial.tabs[sourceTabId]?.current.path : undefined;
    const destination =
      initial.editorGroups[sourceIndex + 1] ??
      (initial.editorGroups.length > 1 ? initial.editorGroups.at(-1) : undefined);
    const groupOrder = initial.editorGroups.map((group) => group.id).join("|");
    const openVersion = destination
      ? documentOpenRequestsRef.current.get(destination.id)
      : undefined;
    return () => {
      const current = appStateRef.current;
      return (
        !nativeCloseCommittedRef.current &&
        current.editorGroups.map((group) => group.id).join("|") === groupOrder &&
        current.editorGroups[sourceIndex]?.activeTabId === sourceTabId &&
        (!sourceTabId || current.tabs[sourceTabId]?.current.path === sourcePath) &&
        (!destination ||
          (current.editorGroups.find((group) => group.id === destination.id)
            ?.activeTabId === destination.activeTabId &&
            documentOpenRequestsRef.current.get(destination.id) === openVersion))
      );
    };
  };

  const showCodeInRightGroup = async (
    preview: LocalFilePreview,
    requestId: number,
    sourceGroupId: string,
    requestIsCurrent: () => boolean,
  ) => {
    if (!requestIsCurrent()) return;
    const result = await adapter.openDocument(preview.path);
    if (sidePreviewRequestRef.current !== requestId || !requestIsCurrent()) return;
    if (result.status !== "editable") {
      setStatus({ error: t("status.openFailed", { error: t("preview.unavailable") }) });
      return;
    }
    const next = commitAction({
      type: "editor-group/open-right",
      sourceGroupId,
      newGroupId: `editor-group-${groupCounter.current++}`,
      tabId: nextTabId(),
      document: toOpenDocument(result),
      focus: appStateRef.current.activeEditorGroupId === sourceGroupId,
    });
    const rightIndex = Math.min(
      next.editorGroups.findIndex((group) => group.id === sourceGroupId) + 1,
      next.editorGroups.length - 1,
    );
    const tabId = next.editorGroups[rightIndex]?.activeTabId;
    if (tabId)
      setCodeTargetLines((current) => {
        const updated = { ...current };
        if (preview.targetLine) updated[tabId] = preview.targetLine;
        else delete updated[tabId];
        return updated;
      });
    setWorkspaceHistory((current) =>
      rememberFile(current, { path: result.path, name: fileName(result.path) }, Date.now()),
    );
    closeLocalPreview();
    setStatus(t("status.previewOpenedRight", { name: fileName(preview.path) }));
  };

  const openLocalPreviewOnRight = async (preview: LocalFilePreview) => {
    const sourceGroupId =
      localPreview?.sourceGroupId ?? appStateRef.current.activeEditorGroupId;
    const requestId = ++sidePreviewRequestRef.current;
    const requestIsCurrent = rightOpenGuard(sourceGroupId);
    setBusy(true);
    try {
      await showCodeInRightGroup(preview, requestId, sourceGroupId, requestIsCurrent);
    } catch (error) {
      if (sidePreviewRequestRef.current === requestId && requestIsCurrent())
        setStatus({ error: t("status.openFailed", { error: readableError(error) }) });
    } finally {
      if (sidePreviewRequestRef.current === requestId) setBusy(false);
    }
  };

  const openLocalReferenceOnRight = async (
    reference: string,
    documentPath = activeSession?.path,
    sourceGroupId = appStateRef.current.activeEditorGroupId,
  ) => {
    if (!documentPath) return;
    const requestId = ++sidePreviewRequestRef.current;
    const requestIsCurrent = rightOpenGuard(sourceGroupId);
    setBusy(true);
    closeLocalPreview();
    try {
      const preview = await adapter.previewLocalFile(reference, documentPath);
      if (sidePreviewRequestRef.current !== requestId) return;
      await showCodeInRightGroup(preview, requestId, sourceGroupId, requestIsCurrent);
    } catch (error) {
      if (sidePreviewRequestRef.current === requestId && requestIsCurrent())
        setStatus({ error: t("status.openFailed", { error: readableError(error) }) });
    } finally {
      if (sidePreviewRequestRef.current === requestId) setBusy(false);
    }
  };

  useEffect(
    () => () => {
      clearLocalPreviewTimer();
      localPreviewRequestRef.current += 1;
    },
    [clearLocalPreviewTimer],
  );

  const localReferenceAtEvent = (target: EventTarget | null) => {
    const element = target instanceof Element ? target : null;
    const code = element?.closest<HTMLElement>(".ProseMirror code");
    if (!code || code.closest(".milkdown-code-block")) return null;
    const tabId = code.closest<HTMLElement>("[data-tab-id]")?.dataset.tabId;
    const documentPath = tabId ? appStateRef.current.tabs[tabId]?.current.path : undefined;
    if (!documentPath) return null;
    const sourceGroupId = tabId ? selectTabGroupId(appStateRef.current, tabId) : undefined;
    const image = imageReferenceFromLink(documentPath, code.textContent ?? "");
    if (image) return { code, image, reference: null, documentPath, sourceGroupId };
    const reference = localFileReferenceFromText(code.textContent ?? "");
    return reference ? { code, image: null, reference, documentPath, sourceGroupId } : null;
  };

  const handleEditorPointerOver = (event: ReactPointerEvent<HTMLElement>) => {
    const match = localReferenceAtEvent(event.target);
    if (!match?.reference) return;
    clearLocalPreviewTimer();
    const bounds = match.code.getBoundingClientRect();
    localPreviewTimerRef.current = window.setTimeout(() => {
      void loadLocalPreview(
        match.reference.reference,
        bounds.left,
        bounds.bottom + 8,
        match.documentPath,
        match.sourceGroupId,
      );
    }, 320);
  };

  const handleEditorPointerOut = (event: ReactPointerEvent<HTMLElement>) => {
    const match = localReferenceAtEvent(event.target);
    if (!match) return;
    const related = event.relatedTarget instanceof Element ? event.relatedTarget : null;
    if (related?.closest(".local-file-preview-popover")) return;
    clearLocalPreviewTimer();
    localPreviewTimerRef.current = window.setTimeout(closeLocalPreview, 180);
  };

  const handleEditorClick = (event: ReactMouseEvent<HTMLElement>) => {
    const match = localReferenceAtEvent(event.target);
    if (!match) return;
    event.preventDefault();
    const bounds = match.code.getBoundingClientRect();
    clearLocalPreviewTimer();
    if (match.image) {
      closeLocalPreview();
      setVisual(match.image);
      return;
    }
    if (appStateRef.current.editorGroups.length > 1) {
      void openLocalReferenceOnRight(
        match.reference.reference,
        match.documentPath,
        match.sourceGroupId,
      );
      return;
    }
    void loadLocalPreview(
      match.reference.reference,
      bounds.left,
      bounds.bottom + 8,
      match.documentPath,
      match.sourceGroupId,
    );
  };

  const handleInternalLink = (
    target: string,
    disposition: LinkDisposition,
    sourceTabId?: string,
  ) => {
    const sourceTab = sourceTabId
      ? appStateRef.current.tabs[sourceTabId]
      : selectActiveTab(appStateRef.current);
    const session = sourceTab
      ? selectCurrentSession(appStateRef.current, sourceTab.id)
      : undefined;
    if (!session) return;
    const image = imageReferenceFromLink(session.path, target);
    if (image) {
      closeLocalPreview();
      setVisual(image);
      return;
    }
    const owningWorkspace = workspaces
      .filter(
        (item) =>
          session.path === item.selection.path ||
          session.path.startsWith(`${item.selection.path.replace(/\/$/u, "")}/`),
      )
      .sort((left, right) => right.selection.path.length - left.selection.path.length)[0];
    const resolved = resolveWorkspaceLink(session.path, target, [
      ...(owningWorkspace?.nodes ?? []),
      ...workspaces
        .filter((item) => item !== owningWorkspace)
        .flatMap((item) => item.nodes),
    ]);
    if (resolved.kind === "internal") {
      void openDocument(resolved.path, disposition, resolved.anchor, undefined, {
        sourceTabId: sourceTab?.id,
        markdownLink: true,
      });
    } else if (resolved.kind === "external") {
      void (async () => {
        try {
          if (/^https?:/iu.test(resolved.href) && adapter.openExternalUrl) {
            await adapter.openExternalUrl(resolved.href);
          } else {
            window.open(resolved.href, "_blank", "noopener,noreferrer");
          }
          setStatus(t("status.externalOpened"));
        } catch (error) {
          setStatus({
            error: t("status.externalOpenFailed", { error: readableError(error) }),
          });
        }
      })();
    } else {
      const localReference = localFileReferenceFromText(target);
      if (localReference) {
        if (appStateRef.current.editorGroups.length > 1) {
          void openLocalReferenceOnRight(
            localReference.reference,
            session.path,
            sourceTab ? selectTabGroupId(appStateRef.current, sourceTab.id) : undefined,
          );
        } else {
          void loadLocalPreview(
            localReference.reference,
            Math.max(24, window.innerWidth / 2 - 320),
            Math.max(90, window.innerHeight / 3),
            session.path,
            sourceTab ? selectTabGroupId(appStateRef.current, sourceTab.id) : undefined,
          );
        }
      } else {
        setStatus({ error: t("status.linkNotFound", { target }) });
      }
    }
  };

  const pasteClipboardImage = useCallback(
    async (
      tabId: string,
      selection: { readonly from: number; readonly to: number },
      kind: ClipboardImagePasteKind = "image",
    ): Promise<string> => {
      const state = appStateRef.current;
      const tab = state.tabs[tabId];
      const session = tab ? selectCurrentSession(state, tab.id) : undefined;
      if (
        readingModeRef.current ||
        locksRef.current.has(tabId) ||
        !tab ||
        !session ||
        session.kind !== "markdown" ||
        imageSaveAsPendingRef.current
      )
        return "";

      setImagePasteFailure(null);
      const request = ++imagePasteCounterRef.current;
      imagePasteRequestsRef.current.set(tabId, request);
      const originalText = session.text;
      const originalMode = tab.current.view.editorMode;
      let documentPath = session.path;
      const needsSaveAs = isUntitledPath(documentPath);
      const stillCurrent = () => {
        const latest = appStateRef.current;
        const latestTab = latest.tabs[tabId];
        const latestSession = latest.sessions[documentPath];
        return (
          !readingModeRef.current &&
          !locksRef.current.has(tabId) &&
          imagePasteMountedRef.current &&
          imagePasteRequestsRef.current.get(tabId) === request &&
          latest.editorGroups.some((group) => group.activeTabId === tabId) &&
          !nativeCloseCommittedRef.current &&
          latestTab?.current.documentId === documentPath &&
          latestTab.current.view.editorMode === originalMode &&
          latestSession?.kind === "markdown" &&
          latestSession.text === originalText &&
          !latestSession.externalChange
        );
      };

      pendingImageWrites.current++;
      try {
        const localPaths =
          typeof kind === "object"
            ? await adapter.selectLocalImages?.(locale, kind.droppedNames)
            : undefined;
        if (typeof kind === "object") {
          if (!localPaths) throw { code: "desktopOnly" };
          if (!localPaths.length || !stillCurrent()) return "";
        }
        if (needsSaveAs) {
          imageSaveAsPendingRef.current = true;
          let savedPath: string | undefined;
          try {
            if (
              !localPaths &&
              adapter.hasClipboardImage &&
              !(await adapter.hasClipboardImage())
            ) {
              if (kind === "native-fallback") return "";
              throw { code: "clipboardNoImage" };
            }
            if (!stillCurrent()) return "";
            savedPath = await saveActiveDocument(false, session.id);
          } finally {
            imageSaveAsPendingRef.current = false;
          }
          if (!savedPath) return "";
          documentPath = savedPath;
        }
        if (!stillCurrent()) return "";
        let markdown: string;
        const owner = workspacesRef.current
          .filter((item) => pathIsAtOrBelow(documentPath, item.selection.path))
          .sort(
            (left, right) => right.selection.path.length - left.selection.path.length,
          )[0];
        const directoryPath =
          (owner
            ? getWorkspaceImageDirectory(workspaceHistoryRef.current, owner.selection.path)
            : null) ?? null;
        if (localPaths) {
          markdown = localPaths
            .map((path) => `![](${relativeLink(documentPath, path)})`)
            .join("\n\n");
          if (adapter.collectLocalImages) {
            const preview = await adapter
              .collectLocalImages(documentPath, directoryPath, localPaths)
              .catch(() => undefined);
            if (!stillCurrent()) return "";
            const choice = await new Promise<"link" | "copy" | "cancel">((resolve) => {
              setImageChoice({
                uris: preview,
                names: localPaths.map(fileName),
                directory: directoryPath ?? documentPath.replace(/[/\\][^/\\]+$/u, ""),
                finish: (decision) => {
                  setImageChoice(null);
                  resolve(decision);
                },
              });
            });
            if (!stillCurrent() || choice === "cancel") return "";
            if (choice === "copy" && preview) {
              const copied = await adapter.collectLocalImages(
                documentPath,
                directoryPath,
                localPaths,
                preview,
              );
              if (!stillCurrent()) return "";
              markdown = copied.map((uri) => "![](" + uri + ")").join("\n\n");
            }
          }
        } else {
          const saved = directoryPath
            ? await adapter.saveClipboardImage(documentPath, directoryPath)
            : await adapter.saveClipboardImage(documentPath);
          if (!stillCurrent()) return "";
          markdown = `![](${saved.markdownUri})`;
          setStatus(t("status.screenshotSaved", { path: saved.path }));
        }
        if (needsSaveAs) {
          // Save As remounts the editor with its new path. Let that surface apply
          // the insertion as a normal undoable transaction, never edit raw text here.
          setImageInsertRequests((current) => ({
            ...current,
            [tabId]: {
              id: request,
              documentId: documentPath,
              markdown,
              expectedText: originalText,
              editorMode: originalMode,
              selection,
            },
          }));
          return "";
        }
        return markdown;
      } catch (error) {
        if (
          kind === "native-fallback" &&
          typeof error === "object" &&
          error !== null &&
          "code" in error &&
          error.code === "clipboardNoImage"
        )
          return "";
        if (!stillCurrent()) return "";
        const message =
          typeof kind === "object" &&
          adapter.collectLocalImages &&
          error &&
          typeof error === "object" &&
          "code" in error &&
          (error.code === "imageConflict" || error.code === "io")
            ? locale === "zh-CN"
              ? "图片收纳失败，未插入链接。请检查目标目录和重名文件，已完成的副本会保留。"
              : "No links inserted. Check the folder and conflicts. Completed copies are retained."
            : typeof kind === "object"
              ? locale === "zh-CN"
                ? "请选择至多 32 张本地图片。拖入失败时可用右键插入。"
                : "Choose up to 32 local images. If dropping fails, use the context menu."
              : clipboardImageError(error, t);
        // The original untitled surface no longer exists after Save As.
        if (needsSaveAs) {
          setImagePasteFailure({ tabId, documentId: documentPath, error: message });
          return "";
        }
        throw new Error(message);
      } finally {
        pendingImageWrites.current--;
      }
    },
    [adapter, locale, saveActiveDocument, t],
  );

  const activeSaveFailure =
    activeSession && saveFailure?.documentId === activeSession.id
      ? t("status.saveFailed", { error: saveFailure.error })
      : null;
  const activeImagePasteFailure =
    imagePasteFailure &&
    activeTab?.id === imagePasteFailure.tabId &&
    activeSession?.id === imagePasteFailure.documentId
      ? t("status.imageSaveFailed", { error: imagePasteFailure.error })
      : null;
  const activeExportFailure =
    activeSession && exportFailure?.documentId === activeSession.id
      ? t("export.failed", { error: exportFailure.error })
      : null;
  const activeStatusFailure =
    activeSaveFailure ??
    activeImagePasteFailure ??
    activeExportFailure ??
    (localizedStatus.locale === locale && localizedStatus.failed ? status : null);

  const statusText =
    activeStatusFailure ??
    (attachmentHint
      ? (activeSession?.dirty ? t("tabs.unsaved") + " · " : "") +
        t("workspace.doubleClickSystem")
      : activeSession?.dirty
        ? t("tabs.unsaved")
        : status);

  const navigateHistory = (direction: "back" | "forward") => {
    const state = appStateRef.current;
    const destination = selectNavigationDestination(state, direction);
    if (!destination) return;
    // Back/forward is a window-level action. No older read in any split may
    // overwrite the restored visit after this point.
    for (const { id: groupId } of state.editorGroups) {
      documentOpenRequestsRef.current.set(
        groupId,
        (documentOpenRequestsRef.current.get(groupId) ?? 0) + 1,
      );
    }
    setCodeTargetLines((current) => {
      if (!current[destination.tabId]) return current;
      const next = { ...current };
      delete next[destination.tabId];
      return next;
    });
    setEditorRevealForTab(destination.tabId, {
      documentId: destination.entry.documentId,
      position:
        destination.entry.view.editorMode === "visual"
          ? destination.entry.view.visualSelectionFrom
          : destination.entry.view.selectionFrom,
      requestId: revealCounter.current++,
      scrollTop:
        destination.entry.view.editorMode === "visual"
          ? destination.entry.view.visualScrollTop
          : destination.entry.view.sourceScrollTop,
    });
    commitAction(
      direction === "back"
        ? goNavigationBack(selectActiveTab(state)?.current.view)
        : goNavigationForward(selectActiveTab(state)?.current.view),
    );
    setStatus(t("status.restored", { name: fileName(destination.entry.path) }));
  };

  const recordEditorView = (
    tabId: string,
    documentId: string,
    mode: "visual" | "source",
    view: { scrollTop: number; selectionFrom: number; selectionTo: number },
  ) => {
    const tab = appStateRef.current.tabs[tabId];
    if (!tab || tab.current.documentId !== documentId) return;
    const previous = tab.current.view;
    const next = createViewState({
      ...previous,
      ...(mode === "visual"
        ? {
            visualScrollTop: view.scrollTop,
            visualSelectionFrom: view.selectionFrom,
            visualSelectionTo: view.selectionTo,
          }
        : {
            sourceScrollTop: view.scrollTop,
            selectionFrom: view.selectionFrom,
            selectionTo: view.selectionTo,
          }),
    });
    if (
      previous.sourceScrollTop !== next.sourceScrollTop ||
      previous.visualScrollTop !== next.visualScrollTop ||
      previous.selectionFrom !== next.selectionFrom ||
      previous.selectionTo !== next.selectionTo ||
      previous.visualSelectionFrom !== next.visualSelectionFrom ||
      previous.visualSelectionTo !== next.visualSelectionTo
    )
      commitAction(updateView(tabId, next));
  };

  const copySection = useCallback(
    (section: string) => {
      const source = selectActiveTab(appStateRef.current)?.current.path;
      void copyText(section, source).then(
        () => setStatus(t("outline.copied")),
        () => setStatus({ error: t("outline.copyFailed") }),
      );
    },
    [t],
  );
  const outlineLineLabel = useCallback((line: number) => t("outline.line", { line }), [t]);
  const outlineMoveFailed = useCallback(
    (reason: import("../../features/workspace/sectionMove").MoveError) => {
      const messages = {
        boundary: [
          "章节边界不明确，请选择同级标题。",
          "Choose a heading at the same level with clear section boundaries.",
        ],
        definition: [
          "移动范围包含链接或脚注定义，请在源码中调整。",
          "The range contains link or footnote definitions. Reorder in source.",
        ],
        duplicate: [
          "移动会改变重名标题的锚点，请先区分标题。",
          "Rename duplicate headings before moving to keep anchors stable.",
        ],
        editor: [
          "未移动。请结束组词、取消跨章节选区后重试。",
          "Finish composition and clear cross-section selections before moving.",
        ],
      } as const;
      setStatus({ error: messages[reason][locale === "zh-CN" ? 0 : 1] });
    },
    [locale],
  );
  const navigateOutline = useCallback(
    (item: ReturnType<typeof extractOutline>[number], headingIndex: number) => {
      const state = appStateRef.current;
      const tab = selectActiveTab(state);
      if (!tab) return;
      const groupId = selectTabGroupId(state, tab.id);
      if (groupId) {
        documentOpenRequestsRef.current.set(
          groupId,
          (documentOpenRequestsRef.current.get(groupId) ?? 0) + 1,
        );
      }
      commitAction(
        navigateToView(
          tab.id,
          createViewState({
            ...tab.current.view,
            selectionFrom: item.from,
            selectionTo: item.from,
            visualSelectionFrom: item.from,
            visualSelectionTo: item.from,
          }),
        ),
      );
      setEditorRevealForTab(tab.id, {
        documentId: tab.current.documentId,
        headingText: item.title,
        headingIndex,
        position: item.from,
        requestId: revealCounter.current++,
      });
    },
    [commitAction, setEditorRevealForTab],
  );

  const finishComposition = (id: string, target: EventTarget) => {
    if (composingEditors.current.get(id) !== target) return;
    composingEditors.current.delete(id);
    // A cancelled composition can end without a text change. Restart the
    // timer directly instead of triggering a React selection snapshot.
    if (settings.autoSaveMode === "afterDelay") syncAutoSave();
  };
  const renderTabEditor = (tab: Tab, focused: boolean) => {
    const session = appState.sessions[tab.current.documentId];
    if (!session) return null;
    const protectedTab = readingMode || locks.has(tab.id);
    const withExternalNotice = (editor: React.ReactNode) => (
      <div
        className="external-document-view"
        ref={focused ? activeEditorHost : null}
        data-session={session.id}
        data-editor-tab={tab.id}
        onCompositionStartCapture={(event) => {
          const target = event.target;
          if (
            !(target instanceof HTMLElement) ||
            !target.closest(".ProseMirror,.cm-content")
          )
            return;
          composingEditors.current.set(session.id, target);
          invalidateScheduledAutoSave(session.id);
        }}
        onCompositionEndCapture={(event) => finishComposition(session.id, event.target)}
        onBlurCapture={(event) => finishComposition(session.id, event.target)}
      >
        {session.externalChange && (
          <ExternalChangeBanner
            adapter={adapter}
            key={`${session.id}:${session.externalChange.status}:${session.externalChange.revision}`}
            session={session}
            onReload={() => resolveExternalChange(session.id, false)}
            onOverwrite={() => resolveExternalChange(session.id, true)}
            onSaveAs={() => void saveActiveDocument(true, session.id)}
          />
        )}
        {editor}
      </div>
    );
    const mode = session.mode === "sourceOnly" ? "source" : tab.current.view.editorMode;
    const rebasing = renamePrompt?.phase === "saving" ? renamePrompt.rebasing : undefined;
    const initialView = {
      scrollTop:
        mode === "visual"
          ? tab.current.view.visualScrollTop
          : tab.current.view.sourceScrollTop,
      selectionFrom:
        mode === "visual"
          ? tab.current.view.visualSelectionFrom
          : tab.current.view.selectionFrom,
      selectionTo:
        mode === "visual"
          ? tab.current.view.visualSelectionTo
          : tab.current.view.selectionTo,
    };
    if (session.kind === "text") {
      return withExternalNotice(
        <div className="code-document-view">
          <CodeFilePreview
            findRequest={findRequests[tab.id]}
            onFindRequestConsumed={(request) => consumeFindRequest(tab.id, request)}
            codeWrap={settings.codeWrap}
            content={session.text}
            editable
            readOnly={protectedTab}
            initialView={{
              scrollTop: tab.current.view.sourceScrollTop,
              selectionFrom: tab.current.view.selectionFrom,
              selectionTo: tab.current.view.selectionTo,
            }}
            instanceId={tab.id}
            editorKey={session.editorKey}
            historySlot={tabHistory.forTab(tab.id, session.editorKey)}
            language={session.language}
            locale={locale}
            onChange={(text) => editSessionDocument(session.id, text)}
            onViewChange={(view) => recordEditorView(tab.id, session.id, "source", view)}
            path={session.path}
            showLineNumbers={settings.showCodeLineNumbers}
            targetLine={codeTargetLines[tab.id]}
            variant="tab"
          />
        </div>,
      );
    }
    if (pendingTab === tab.id && mode === "visual") {
      return (
        <div
          className="editor-loading editor-loading--switch"
          aria-busy="true"
          onPointerDown={() => setPendingTab(null)}
        >
          <span>{fileName(session.path)}</span>
        </div>
      );
    }
    return withExternalNotice(
      <MarkdownEditor
        imageBase={
          rebasing?.editorKey === session.editorKey && rebasing.original === session.text
            ? rebasing.path
            : undefined
        }
        highlights={marksByPath.get(session.path)}
        onReadingAction={(editor, action) => {
          const selection = window.getSelection();
          if (
            (!readingModeRef.current && !locksRef.current.has(tab.id)) ||
            !selection?.rangeCount ||
            selection.isCollapsed ||
            !editor.contains(selection.getRangeAt(0).commonAncestorContainer)
          )
            return;
          if (action === "copy") {
            void copyText(selection.toString()).then(
              () => setStatus(zh ? "已复制原文" : "Text copied"),
              () => setStatus({ error: t("outline.copyFailed") }),
            );
          } else if (action === "highlight") highlightSelection(editor, session);
          else {
            const mark = selectedText(editor, session.path, session.text);
            if (mark && mark !== "tooLong") createExcerpt(mark);
            else
              setStatus({
                error: zh
                  ? "请选择不超过 2,000 字的正文"
                  : "Select up to 2,000 characters of text",
              });
          }
        }}
        onHighlightSelection={
          isUntitledPath(session.path)
            ? undefined
            : (editor) => highlightSelection(editor, session)
        }
        visualDocumentCache={visualDocumentCache}
        historySlot={tabHistory.forTab(tab.id, session.editorKey)}
        findRequest={findRequests[tab.id]}
        onFindRequestConsumed={(request) => consumeFindRequest(tab.id, request)}
        autofocus={focused && !settingsVisible}
        codeWrap={settings.codeWrap}
        documentId={session.id}
        initialView={initialView}
        instanceId={tab.id}
        editorKey={session.editorKey}
        mode={session.mode}
        locale={settings.locale}
        presentationMode={mode}
        readOnly={protectedTab}
        showCodeLineNumbers={settings.showCodeLineNumbers}
        showTypingHints={settings.showTypingHints && !protectedTab}
        onChange={(text) => editSessionDocument(session.id, text)}
        onImagePaste={(selection, kind) => pasteClipboardImage(tab.id, selection, kind)}
        imageInsertRequest={
          imageInsertRequests[tab.id]?.documentId === session.id &&
          imageInsertRequests[tab.id]?.editorMode === mode
            ? imageInsertRequests[tab.id]
            : undefined
        }
        onImageInsertConsumed={(id) =>
          setImageInsertRequests((current) => {
            if (current[tab.id]?.id !== id) return current;
            const next = { ...current };
            delete next[tab.id];
            return next;
          })
        }
        onInternalLink={(target, disposition) =>
          handleInternalLink(target, disposition, tab.id)
        }
        onPasteError={(message) =>
          setImagePasteFailure({
            tabId: tab.id,
            documentId: session.id,
            error: message,
          })
        }
        onPasteRejected={setStatus}
        onOpenVisual={setVisual}
        onViewChange={(view) => recordEditorView(tab.id, session.id, mode, view)}
        onRevealConsumed={(requestId) =>
          setEditorReveals((current) => {
            const pending = current[tab.id];
            if (!pending || pending.requestId !== requestId) return current;
            const next = { ...current };
            delete next[tab.id];
            return next;
          })
        }
        reveal={
          editorReveals[tab.id]?.documentId === session.id
            ? editorReveals[tab.id]
            : undefined
        }
        linkCatalog={isUntitledPath(session.path) ? undefined : linkCatalog}
        linkEdits={session.linkEdits}
        value={session.text}
      />,
    );
  };

  const toggleMark = useCallback(
    (mark: ReadingMark) => {
      const existing = marks.some((m) => sameMark(m, mark));
      if (!existing && marks.length >= MAX_MARKS) {
        setStatus({
          error: zh
            ? "已达到 300 条上限，请先移除部分书签或划线"
            : "Limit of 300 reached. Remove a bookmark or highlight first.",
        });
        return false;
      }
      setMarks((previous) =>
        existing
          ? previous.filter((m) => !sameMark(m, mark))
          : [{ ...mark, createdAt: Date.now() }, ...previous],
      );
      setStatus(
        existing
          ? zh
            ? "已移除标记"
            : "Mark removed"
          : zh
            ? "已加入本机书签"
            : "Bookmarked on this device",
      );
      return true;
    },
    [marks, zh],
  );
  const copyMark = useCallback(
    (mark: ReadingMark, withQuote = false) => {
      const destination = withQuote ? activeDocumentPath : undefined;
      void copyText(
        withQuote ? excerpt(mark, destination) : sourceLink(mark),
        destination,
      ).then(
        () =>
          setStatus(
            withQuote
              ? zh
                ? "已复制摘录"
                : "Quote copied"
              : zh
                ? "已复制来源链接"
                : "Source link copied",
          ),
        () => setStatus({ error: t("outline.copyFailed") }),
      );
    },
    [zh, t, activeDocumentPath],
  );
  function highlightSelection(editor: Element, session: { path: string; text: string }) {
    const mark = selectedText(editor, session.path, session.text);
    if (mark === "tooLong") {
      setStatus({ error: zh ? "划线最多 2,000 字" : "Select up to 2,000 characters" });
    } else if (mark && marks.some((m) => sameMark(m, mark))) {
      setStatus(zh ? "已在书签中" : "Already bookmarked");
    } else if (mark) {
      return toggleMark(mark);
    } else {
      setStatus({ error: zh ? "请选择正文文字" : "Select text to highlight" });
    }

    return false;
  }
  const addSectionBookmark = (mark?: ReadingMark) => {
    if (!mark?.anchor) {
      setStatus({ error: zh ? "当前位置没有可收藏的标题" : "No heading to bookmark here" });
      return;
    }
    const section = { path: mark.path, title: mark.title, anchor: mark.anchor };
    if (marks.some((m) => sameMark(m, section))) {
      setStatus(zh ? "当前章节已在书签中" : "Section already bookmarked");
    } else {
      toggleMark(section);
    }
  };
  const currentSection = () => {
    const host = activeEditorHost.current;
    if (!host || !activeSession) return;
    const items = extractOutline(activeSession.text);
    const index = visibleHeadingIndex(host, items);
    return index < 0
      ? undefined
      : sectionMarks(activeSession.path, items.slice(0, index + 1))[index];
  };
  const bookmarkCurrentSection = () => addSectionBookmark(currentSection());
  const rebindSection = (mark: ReadingMark) => {
    const section = currentSection();
    if (!section?.anchor || section.path !== mark.path) {
      setStatus({ error: zh ? "当前位置没有可绑定的标题" : "No heading to bind here" });
      return;
    }
    if (marks.some((other) => other !== mark && sameMark(other, section))) {
      setStatus(zh ? "当前章节已在书签中" : "Section already bookmarked");
      return;
    }
    setMarks((previous) => previous.map((item) => (item === mark ? section : item)));
    setStaleBookmark(undefined);
    setStatus(zh ? "已绑定到 " + section.title : "Bound to " + section.title);
  };
  const collectMarks = (picks: ReadingMark[], id?: string) => {
    if (!picks.length || picks.some((mark) => !mark.selection)) return false;
    if (!id) {
      newDocument("markdown", undefined, {
        id: "excerpt",
        title: zh ? "摘录" : "Collection",
        description: "",
        markdown: collectExcerpts(picks),
      });
      return true;
    }
    const state = appStateRef.current;
    const tab = state.tabs[id];
    const session = tab && state.sessions[tab.current.documentId];
    const host = Array.from(
      document.querySelectorAll<HTMLElement>(".external-document-view[data-editor-tab]"),
    ).find((el) => el.dataset.editorTab === id);
    const ok = !!(
      tab &&
      !renameInFlight.current &&
      pendingTab !== id &&
      host &&
      session?.kind === "markdown" &&
      !picks.some((mark) => mark.path === session.path) &&
      !session.externalChange &&
      !readingModeRef.current &&
      !locksRef.current.has(id) &&
      host.dataset.session === session.id &&
      appendExcerpt(
        host,
        session.mode === "sourceOnly" ? "source" : tab.current.view.editorMode,
        session.text,
        collectExcerpts(picks, session.path),
      )
    );
    setStatus(
      ok
        ? zh
          ? "已追加到 " + fileName(session!.path)
          : "Appended to " + fileName(session!.path)
        : {
            error: zh
              ? "未追加，请确认目标可编辑且已结束组词"
              : "Cannot append. Check the target and finish composition.",
          },
    );
    return ok;
  };
  const createExcerpt = (mark: ReadingMark) => {
    newDocument("markdown", undefined, {
      id: "excerpt",
      title: zh ? "摘录" : "Excerpt",
      description: "",
      markdown: excerpt(mark),
    });
    if (readingMode)
      setStatus(
        zh
          ? "已新建摘录，切换到编辑即可修改"
          : "Excerpt created. Switch to Edit to make changes.",
      );
  };
  const selectedMark = useMemo(() => {
    const target = contextMenu.target;
    if (!contextMenu.open || !(target instanceof Element)) return null;
    const id = target.closest<HTMLElement>("[data-document-id]")?.dataset.documentId;
    const session = id && appState.sessions[id];
    return session && session.kind === "markdown" && !isUntitledPath(session.path)
      ? selectedText(target, session.path, session.text)
      : null;
  }, [contextMenu, appState.sessions]);
  // Keep a single action strip even when several groups are visible.
  const joinedTabs =
    editorGroups.length === 1 && (restoreDismissed || !restoreIssues.length);
  const readingModeSwitch = (
    <div
      className="editor-mode-switch reading-mode-switch"
      role="group"
      aria-label={t("toolbar.readingMode")}
    >
      <button
        type="button"
        aria-pressed={readingMode}
        aria-label={t("toolbar.reading")}
        onClick={() => switchReadingMode(true)}
        title={t("toolbar.readingHint")}
      >
        <ModeIcon mode="read" />
        {readingMode ? (zh ? "阅读中" : "Reading") : t("toolbar.reading")}
      </button>
      <button
        type="button"
        aria-pressed={!readingMode}
        onClick={() => switchReadingMode(false)}
        title={t("toolbar.editingHint")}
      >
        <ModeIcon mode="edit" />
        {t("toolbar.editing")}
      </button>
    </div>
  );

  return (
    <div
      className={`app-shell${sidebarCollapsed ? " app-shell--sidebar-collapsed" : ""}${focusMode ? " app-shell--focus" : ""}`}
      data-joined-tabs={joinedTabs || undefined}
      data-reading-mode={readingMode}
      data-locked={activeLocked || undefined}
      data-editor-menu={
        contextMenu.open || moreMenuVisible || workspaceMenuVisible || undefined
      }
      onContextMenu={onContextMenu}
      onPointerDownCapture={onPointerDownCapture}
    >
      {focusMode && (
        <div className="focus-mode-actions">
          {readingModeSwitch}
          <button
            className="focus-mode-exit"
            type="button"
            onClick={() => setFocusMode(false)}
            data-hint={exitFocusLabel}
            data-hint-key={formatShortcut("Mod+Shift+Enter")}
          >
            {exitFocusLabel} <kbd>Esc</kbd>
          </button>
        </div>
      )}
      <header className="shell-toolbar">
        <div className="shell-toolbar__cluster" aria-label={t("toolbar.navigation")}>
          <button
            aria-label={t("toolbar.back")}
            className="icon-button"
            disabled={!activeTab || !canGoBack}
            onClick={() => navigateHistory("back")}
            type="button"
          >
            <ArrowLeftIcon />
          </button>
          <button
            aria-label={t("toolbar.forward")}
            className="icon-button"
            disabled={!activeTab || !canGoForward}
            onClick={() => navigateHistory("forward")}
            type="button"
          >
            <ArrowRightIcon />
          </button>
        </div>

        <button
          aria-label={
            sidebarCollapsed ? t("toolbar.expandSidebar") : t("toolbar.collapseSidebar")
          }
          aria-pressed={sidebarCollapsed}
          className="icon-button shell-toolbar__sidebar-toggle"
          onClick={() => setSidebarCollapsed((value) => !value)}
          type="button"
        >
          <PanelLeftIcon />
        </button>

        <div
          className="workspace-identity-host"
          onKeyDown={(event) => {
            if (
              event.nativeEvent.isComposing ||
              event.keyCode === 229 ||
              event.altKey ||
              event.metaKey ||
              event.ctrlKey
            )
              return;
            const key = event.key;
            if (key === "Tab") {
              setWorkspaceMenuVisible(false);
              return;
            }
            if (workspaceMenuVisible && (key === "ArrowRight" || key === "ArrowLeft")) {
              const row = (event.target as Element).closest(".workspace-switcher__row");
              if (row) {
                event.preventDefault();
                const target = (event.target as Element).closest("button");
                const other =
                  key === "ArrowRight"
                    ? target?.nextElementSibling
                    : target?.previousElementSibling;
                if (other instanceof HTMLButtonElement)
                  other.focus({ preventScroll: true });
              }
              return;
            }
            if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(key)) return;
            event.preventDefault();
            const direction = key === "ArrowUp" || key === "End" ? "last" : "first";
            if (!workspaceMenuVisible) {
              workspaceFocus.current = direction;
              setWorkspaceMenuVisible(true);
            } else focusMenuItem(event.currentTarget, direction, key.startsWith("Arrow"));
          }}
        >
          <button
            ref={workspaceTrigger}
            aria-expanded={workspaceMenuVisible}
            aria-haspopup="menu"
            aria-label={t("toolbar.switchWorkspace")}
            className="workspace-identity"
            onClick={(event) => {
              if (!workspaceMenuVisible && event.detail === 0)
                workspaceFocus.current = "first";
              setWorkspaceMenuVisible((visible) => !visible);
            }}
            type="button"
          >
            <WorkspaceBadge
              appearance={workspace ? appearanceFor(workspace.path) : undefined}
              fallback={settings.notebookMark}
              className="workspace-identity__mark"
            />
            <span
              className="workspace-identity__current"
              aria-description={workspace?.path}
            >
              <span>{workspace?.name ?? t("toolbar.noWorkspace")}</span>
              {activeParent && <small dir="auto">{activeParent}</small>}
            </span>
            {focusedRoot && (
              <small className="workspace-identity__scope">{zh ? "聚焦" : "Focused"}</small>
            )}
            <ArrowRightIcon
              className="workspace-identity__chevron"
              width="14"
              height="14"
            />
          </button>
          {workspaceMenuVisible && (
            <div className="workspace-switcher" role="menu">
              {workspace && (
                <div
                  className="workspace-switcher__mode"
                  role="group"
                  aria-label={zh ? "工作区模式" : "Workspace mode"}
                >
                  {([false, true] as const).map((single) => (
                    <button
                      key={String(single)}
                      type="button"
                      role="menuitemradio"
                      aria-checked={Boolean(focusedRoot) === single}
                      onClick={() => changeScope(single ? workspace.path : null)}
                    >
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 20 20"
                        stroke="currentColor"
                        strokeWidth="1.6"
                        fill="none"
                        strokeLinejoin="round"
                        strokeLinecap="round"
                      >
                        <path
                          d={
                            single
                              ? "M3 7V3h4m6 0h4v4m0 6v4h-4m-6 0H3v-4M7 10a3 3 0 1 0 6 0 3 3 0 1 0-6 0"
                              : "m2 6 8-4 8 4-8 4zM2 10l8 4 8-4M2 14l8 4 8-4"
                          }
                        />
                      </svg>
                      {single
                        ? zh
                          ? "聚焦工作区"
                          : "Focused"
                        : zh
                          ? "联合工作区"
                          : "Combined"}
                    </button>
                  ))}
                </div>
              )}
              {workspaces.length > 0 && (
                <p className="workspace-switcher__heading">{t("menu.openWorkspaces")}</p>
              )}
              {workspaces.map((item) => (
                <div className="workspace-switcher__row" key={item.selection.path}>
                  <button
                    aria-current={
                      item.selection.path === workspace?.path ? "page" : undefined
                    }
                    onClick={() => {
                      if (focusedRoot) changeScope(item.selection.path);
                      else activateWorkspace(item.selection.path);
                      setWorkspaceMenuVisible(false);
                    }}
                    role="menuitem"
                    aria-description={item.selection.path}
                    type="button"
                  >
                    <WorkspaceBadge
                      appearance={appearanceFor(item.selection.path)}
                      fallback={settings.notebookMark}
                    />
                    <span>{item.selection.name}</span>
                    {workspaceCaptions.has(item.selection.path) && (
                      <small>{workspaceCaptions.get(item.selection.path)}</small>
                    )}
                    {workspace?.path === item.selection.path && (
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 16 16"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.6"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="m3 8 3 3 7-7" />
                      </svg>
                    )}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="workspace-switcher__style"
                    aria-label={
                      (zh ? "图标与颜色 · " : "Icon and color · ") + item.selection.name
                    }
                    onClick={() => editWorkspaceStyle(item.selection)}
                  >
                    <svg
                      viewBox="0 0 20 20"
                      aria-hidden="true"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="m3 13 10-10a2 2 0 0 1 3 0l1 1a2 2 0 0 1 0 3L7 17l-5 1zM12 5l4 4" />
                    </svg>
                  </button>
                  <button
                    aria-label={`${t("menu.removeWorkspace")} ${item.selection.name}`}
                    role="menuitem"
                    className="workspace-switcher__remove"
                    onClick={() => removeWorkspace(item.selection)}
                    type="button"
                  >
                    <CloseIcon />
                  </button>
                </div>
              ))}
              <button
                className="workspace-switcher__open"
                onClick={() => {
                  setWorkspaceMenuVisible(false);
                  void openWorkspace();
                }}
                role="menuitem"
                type="button"
              >
                <PlusIcon />
                {workspaces.length > 0 ? t("menu.addWorkspace") : t("menu.openWorkspace")}
              </button>
              {cleanupAction && (
                <button
                  key="cleanup"
                  type="button"
                  className="workspace-cleanup"
                  data-qualified={cleanupAction.qualified || undefined}
                  role="menuitem"
                  onClick={cleanupAction.run}
                >
                  {cleanupAction.icon}
                  <span>{cleanupAction.label}</span>
                  <small aria-description={cleanupAction.path}>{cleanupAction.hint}</small>
                </button>
              )}
              {recentRoots.length > 0 && (
                <p className="workspace-switcher__heading workspace-switcher__heading--recent">
                  {t("menu.recentWorkspaces")}
                </p>
              )}
              {recentRoots.map((recent) => (
                <button
                  className="workspace-switcher__recent"
                  key={recent.path}
                  onClick={() => {
                    setWorkspaceMenuVisible(false);
                    void openWorkspace(recent);
                  }}
                  role="menuitem"
                  aria-description={recent.path}
                  type="button"
                >
                  <WorkspaceBadge
                    appearance={
                      recent.appearance ?? defaultCover(recent.path, settings.notebookMark)
                    }
                    fallback={settings.notebookMark}
                  />
                  <span>{recent.name}</span>
                  <small>{recentParents?.get(recent.path)}</small>
                </button>
              ))}
              {recentNames &&
                recentGroups.map(({ title, files }, index) => (
                  <div key={index} role="group" aria-labelledby={"recent-files-" + index}>
                    <p
                      id={"recent-files-" + index}
                      className="workspace-switcher__heading workspace-switcher__heading--recent"
                    >
                      {title}
                    </p>
                    {files.map((recent) => (
                      <button
                        className="workspace-switcher__recent workspace-switcher__file"
                        key={recent.path}
                        onClick={() => {
                          setWorkspaceMenuVisible(false);
                          void openDocument(recent.path, "newForeground");
                        }}
                        role="menuitem"
                        aria-description={recent.path}
                        aria-current={
                          activeDocumentPath === recent.path ? "page" : undefined
                        }
                        aria-label={[recent.name, recentParents?.get(recent.path)]
                          .filter(Boolean)
                          .join(" · ")}
                        type="button"
                      >
                        <FileGlyph
                          node={{
                            name: recent.name,
                            kind: /\.(?:md|markdown)$/iu.test(recent.name)
                              ? "markdown"
                              : "text",
                          }}
                        />
                        <span>
                          <NoteName name={recent.name} ambiguous={recentNames} />
                        </span>
                        <small>{recentParents?.get(recent.path)}</small>
                      </button>
                    ))}
                  </div>
                ))}
            </div>
          )}
        </div>

        <div className="document-tools">
          {activeSession?.kind === "markdown" && (
            <button
              className="icon-button type-settings"
              type="button"
              onClick={() => setSettingsPage("reading")}
              aria-label={zh ? "阅读与排版" : "Reading & Type"}
              data-hint={zh ? "阅读与排版" : "Reading & Type"}
            >
              Aa
            </button>
          )}
          {settings.showFavorites && (
            <button
              className="icon-button favorite-current"
              disabled={!activeSession || isUntitledPath(activeSession.path)}
              aria-label={
                activeSession && isFavorite(favorites, activeSession.path)
                  ? favoriteCopy.remove
                  : favoriteCopy.add
              }
              aria-pressed={Boolean(
                activeSession && isFavorite(favorites, activeSession.path),
              )}
              title={
                !activeSession || isUntitledPath(activeSession.path)
                  ? favoriteCopy.unsaved
                  : isFavorite(favorites, activeSession.path)
                    ? favoriteCopy.remove
                    : favoriteCopy.add
              }
              onClick={() => {
                if (activeSession) toggleFileFavorite(activeSession.path);
              }}
              type="button"
            >
              <StarIcon />
            </button>
          )}
          <div className="document-modes" lang={locale}>
            {!focusMode && activeLocked && (
              <button
                type="button"
                className="toolbar__button"
                onClick={() => activeTab && toggleTabLock(activeTab.id)}
                title={zh ? "解除标签只读" : "Unlock tab"}
              >
                {zh ? "标签只读" : "Locked"}
              </button>
            )}
            {!readingMode && activeSession?.kind === "markdown" && (
              <div
                className="editor-mode-switch"
                role="group"
                aria-label={t("toolbar.editorMode")}
              >
                <button
                  aria-pressed={editorMode === "visual"}
                  disabled={activeSession.mode === "sourceOnly"}
                  onClick={() => switchEditorMode("visual")}
                  data-hint-key={
                    editorMode === "source" && activeSession.mode !== "sourceOnly"
                      ? formatShortcut("Mod+/")
                      : undefined
                  }
                  title={
                    activeSession.mode === "sourceOnly"
                      ? t("toolbar.sourceOnlyReason")
                      : t("toolbar.visualEditing")
                  }
                  type="button"
                >
                  <ModeIcon mode="visual" />
                  <span className="control-caption">{t("toolbar.visual")}</span>
                </button>
                <button
                  aria-pressed={editorMode === "source"}
                  onClick={() => switchEditorMode("source")}
                  data-hint-key={
                    editorMode === "visual" ? formatShortcut("Mod+/") : undefined
                  }
                  title={t("toolbar.sourceEditingShortcut")}
                  type="button"
                >
                  <ModeIcon mode="source" />
                  <span className="control-caption">{t("toolbar.source")}</span>
                </button>
              </div>
            )}
            {!focusMode && readingModeSwitch}
          </div>
        </div>
        <button
          className="command-button quick-shortcut"
          aria-label={t("toolbar.quickOpen") + " " + formatShortcut("Mod+K")}
          aria-keyshortcuts="Meta+K Control+K"
          onClick={() =>
            workspaces.length > 0 ||
            appState.tabOrder.length ||
            workspaceHistory.recentFiles.length
              ? openGlobalQuick()
              : void openWorkspace()
          }
          type="button"
        >
          <MenuIcon name="quick" />
          <span aria-hidden="true">{zh ? "找文件" : "Find file"}</span>
        </button>
        <button
          aria-label={t("search.workspace")}
          className="command-button workspace-search-shortcut"
          onClick={showWorkspaceSearch}
          data-hint={t("search.workspace")}
          data-hint-key={formatShortcut("Mod+Shift+F")}
          type="button"
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
          >
            <path d="M3 5h17M3 10h7m-7 5h4" />
            <circle cx="15.5" cy="15" r="4.3" />
            <path d="m19 18.4 3 3" />
          </svg>
        </button>
        <div className="shell-toolbar__actions">
          <div
            className="more-menu-host"
            onKeyDown={(event) => {
              if (
                event.nativeEvent.isComposing ||
                event.keyCode === 229 ||
                event.altKey ||
                event.metaKey ||
                event.ctrlKey
              )
                return;
              const key = event.key;
              const trigger = event.target === moreActionsButtonRef.current;
              if (key === "Tab" && moreMenuVisible) {
                // A second, native Tab step can scroll WebKit to an offscreen selection.
                event.preventDefault();
                event.stopPropagation();
                setMoreMenuVisible(false);
                moreActionsButtonRef.current?.focus({ preventScroll: true });
                return;
              }
              if (
                key !== "ArrowDown" &&
                key !== "ArrowUp" &&
                (!moreMenuVisible || (key !== "Home" && key !== "End"))
              )
                return;
              event.preventDefault();
              event.stopPropagation();
              const direction = key === "ArrowUp" || key === "End" ? "last" : "first";
              if (!moreMenuVisible) {
                moreFocus.current = direction;
                setMoreMenuVisible(true);
              } else
                focusMenuItem(
                  event.currentTarget,
                  direction,
                  !trigger && key.startsWith("Arrow"),
                );
            }}
          >
            <button
              aria-expanded={moreMenuVisible}
              aria-haspopup="menu"
              aria-label={t("toolbar.moreActions")}
              className="icon-button"
              onClick={() => setMoreMenuVisible((visible) => !visible)}
              ref={moreActionsButtonRef}
              type="button"
            >
              <MoreIcon />
            </button>
            {moreMenuVisible && (
              <MoreActions
                searchOnly={[
                  {
                    label: zh ? "显示文件收藏" : "Show file favorites",
                    keywords: "收藏夹 文件收藏 favorites favourites",
                    icon: <MenuIcon name="settings" />,
                    run: () => setSettingsPage("general"),
                  },
                  {
                    label: zh ? "自动保存" : "Auto save",
                    keywords: "保存方式 自动存储 autosave",
                    icon: <MenuIcon name="settings" />,
                    run: () => setSettingsPage("save"),
                  },
                  {
                    label: zh ? "图片保存位置" : "Image save location",
                    keywords: "截图位置 图片目录 截图保存路径 image folder",
                    icon: <MenuIcon name="settings" />,
                    run: () => setSettingsPage("images"),
                  },
                ]}
                onChoose={() => {
                  moreActionsButtonRef.current?.focus({ preventScroll: true });
                  setMoreMenuVisible(false);
                }}
                entries={[
                  !readingMode && {
                    label: zh ? "新建" : "New",
                    icon: <PlusIcon />,
                    detail: zh ? "模板" : "Templates",
                    items: [
                      {
                        label: t("menu.newMarkdown"),
                        shortcut: "Mod+N",
                        run: () => newDocument("markdown"),
                      },
                      { label: t("menu.newText"), run: () => newDocument("text") },
                      {
                        label: templateCopy.title,
                        keywords: "模板 template",
                        run: () => setTemplateVisible(true),
                      },
                    ],
                  },
                  {
                    label: t("menu.openFile"),
                    icon: <MenuIcon name="file" />,
                    shortcut: "Mod+O",
                    run: () => void openSingleFile(),
                  },
                  (!readingMode || !!activeSession?.dirty) && {
                    save: [
                      {
                        label: t("menu.save"),
                        icon: <MenuIcon name="save" />,
                        disabled: !activeSession,
                        shortcut: "Mod+S",
                        run: () => void saveActiveDocument(),
                      },
                      {
                        label: t("menu.saveAs"),
                        icon: <MenuIcon name="saveAs" />,
                        disabled: !activeSession,
                        shortcut: "Mod+Shift+S",
                        run: () => void saveActiveDocument(true),
                      },
                    ],
                  },
                  {
                    export: {
                      locale,
                      disabled:
                        !activeSession ||
                        activeSession.kind !== "markdown" ||
                        activeSession.mode === "sourceOnly" ||
                        exporting ||
                        !adapter.exportHtml,
                      pdfAvailable: Boolean(adapter.exportPdf && getPlatform() === "mac"),
                      onSelect: (format) => {
                        setMoreMenuVisible(false);
                        setExportFormat(format);
                      },
                    },
                  },
                  null,
                  {
                    label: zh ? "本篇工具" : "Note tools",
                    icon: <MenuIcon name="links" />,
                    detail:
                      adapter.kind === "tauri" ? (zh ? "历史版本" : "Versions") : undefined,
                    items: [
                      ...(adapter.kind === "tauri"
                        ? [
                            {
                              label: zh ? "本机历史版本…" : "Local versions…",
                              keywords: "历史记录 版本历史 恢复版本 history restore",
                              icon: <MenuIcon name="history" />,
                              run: () => setVersionsOpen(true),
                            },
                          ]
                        : []),
                      ...(activeSession?.kind === "markdown" &&
                      !isUntitledPath(activeSession.path) &&
                      adapter.inspectDocuments
                        ? [
                            {
                              label: zh
                                ? "检查本篇链接和图片"
                                : "Check local links and images",
                              keywords: "断链 坏链 检查链接 links",
                              run: () => {
                                setCheckingLinks(true);
                                setBacklinkPath(activeSession.path);
                              },
                            },
                            {
                              label: zh ? "本篇图片…" : "Note images…",
                              keywords: "图片管理 附件 images",
                              icon: <MenuIcon name="images" />,
                              run: openNoteImages,
                            },
                          ]
                        : []),
                      {
                        label: t(revealLocationKey()),
                        keywords: "文件位置 打开目录 所在目录 finder reveal folder",
                        icon: <MenuIcon name="folder" />,
                        disabled: !activeSession || isUntitledPath(activeSession.path),
                        run: () => {
                          if (activeSession && !isUntitledPath(activeSession.path))
                            void revealInFileManager(activeSession.path);
                        },
                      },
                    ],
                  },
                  {
                    label: zh ? "查找与导航" : "Find & navigate",
                    icon: <SearchIcon />,
                    detail: zh ? "文件与正文" : "Files & text",
                    items: [
                      {
                        label: t("toolbar.quickOpen"),
                        keywords: "找文件 文件名 查找文件 搜索文件 路径 标签 file path",
                        icon: <MenuIcon name="quick" />,
                        disabled:
                          !workspaces.length &&
                          !appState.tabOrder.length &&
                          !workspaceHistory.recentFiles.length,
                        shortcut: "Mod+K",
                        run: openGlobalQuick,
                      },
                      {
                        label: t("find.currentPage"),
                        keywords: "替换 页内查找 本文查找 replace",
                        disabled: !activeSession,
                        shortcut: "Mod+F",
                        run: findInActivePage,
                      },
                      {
                        label: t("search.workspace"),
                        keywords: "跨目录 搜正文 搜索正文 搜索内容 全局搜索 search text",
                        shortcut: "Mod+Shift+F",
                        run: showWorkspaceSearch,
                      },
                      {
                        label: zh ? "重新打开关闭的标签页" : "Reopen closed tab",
                        keywords: "恢复标签 恢复页面 重开 撤销关闭 restore tab",
                        icon: <MenuIcon name="reopen" />,
                        disabled: !hasClosedFiles,
                        shortcut: "Mod+Shift+T",
                        run: reopenClosed,
                      },
                    ],
                  },
                  null,
                  {
                    label: zh ? "工作区与窗口" : "Workspace & window",
                    icon: <MenuIcon name="workspace" />,
                    detail:
                      adapter.kind === "tauri" ? (zh ? "分屏" : "Layouts") : undefined,
                    items: [
                      {
                        label:
                          workspaces.length > 0
                            ? t("menu.addWorkspace")
                            : t("menu.openWorkspace"),
                        keywords: "打开目录 多工作区 folder",
                        run: () => void openWorkspace(),
                      },
                      ...(mobileAccessAvailable
                        ? [
                            {
                              label: t("mobileAccess.menu"),
                              keywords: "手机 局域网 扫码 mobile phone lan",
                              icon: <MenuIcon name="mobile" />,
                              run: openMobileAccess,
                            },
                          ]
                        : []),
                      ...(adapter.kind === "tauri"
                        ? [
                            {
                              label: zh ? "常用分屏…" : "Saved layouts…",
                              keywords: "布局 分栏 拆分 split layout",
                              icon: <MenuIcon name="split" />,
                              disabled: busy || !sessionRestored || !workspaceRestored,
                              run: () => setLayoutsOpen(true),
                            },
                          ]
                        : []),
                      {
                        label: focusLabel,
                        keywords: "专心 focus",
                        icon: <MenuIcon name="focus" />,
                        shortcut: "Mod+Shift+Enter",
                        run: () => setFocusMode(true),
                      },
                    ],
                  },
                  cleanupAction,
                  null,
                  {
                    label: t("menu.preferences"),
                    keywords: "偏好设置 配置 preferences settings",
                    icon: <MenuIcon name="settings" />,
                    shortcut: "Mod+,",
                    run: () => setSettingsPage("default"),
                  },
                  {
                    label: zh ? "帮助与关于" : "Help & about",
                    icon: <MenuIcon name="help" />,
                    detail: zh ? "快捷键" : "Shortcuts",
                    items: [
                      {
                        label: t("help.title"),
                        keywords: "指南 教程 help",
                        run: () => openHelp(),
                      },
                      {
                        label: zh ? "快捷键速查" : "Shortcut reference",
                        keywords: "热键 快捷键 快捷方式 shortcuts hotkeys keyboard",
                        run: () => openHelp("shortcuts"),
                      },
                      {
                        label: t("about.title"),
                        keywords: "检查更新 软件版本 update about",
                        run: openAbout,
                      },
                    ],
                  },
                ]}
              />
            )}
          </div>
        </div>
      </header>

      {!sidebarCollapsed && (
        <aside className="sidebar" aria-label={t("sidebar.label")}>
          <div
            className="sidebar__mode-tabs"
            lang={locale}
            role="tablist"
            aria-label={t("sidebar.content")}
          >
            <button
              aria-controls="sidebar-panel"
              aria-selected={sidebarMode === "files"}
              className="sidebar__mode-tab"
              onClick={() => setSidebarMode("files")}
              data-hint={t("sidebar.files")}
              role="tab"
              type="button"
            >
              <FolderIcon />
              <span className="control-caption">{t("sidebar.files")}</span>
            </button>
            <button
              aria-controls="sidebar-panel"
              aria-selected={sidebarMode === "outline"}
              className="sidebar__mode-tab"
              onClick={() => setSidebarMode("outline")}
              data-hint={t("sidebar.outline")}
              role="tab"
              type="button"
            >
              <OutlineIcon />
              <span className="control-caption">{t("sidebar.outline")}</span>
            </button>
            <button
              className="sidebar__mode-tab"
              type="button"
              aria-controls="sidebar-panel"
              aria-selected={sidebarMode === "marks"}
              data-hint={zh ? "书签" : "Marks"}
              role="tab"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => setSidebarMode("marks")}
            >
              <BookmarkIcon />
              <span className="control-caption">{zh ? "书签" : "Marks"}</span>
            </button>
            {searchWorkspaces && (
              <button
                className="sidebar__mode-tab"
                type="button"
                aria-controls="sidebar-panel"
                aria-selected={sidebarMode === "search"}
                data-hint={locale === "zh-CN" ? "搜索" : "Search"}
                role="tab"
                onClick={() => setSidebarMode("search")}
              >
                <SearchIcon />
                <span className="control-caption">
                  {locale === "zh-CN" ? "搜索" : "Search"}
                </span>
              </button>
            )}
          </div>

          <div
            className="sidebar__body"
            data-mode={sidebarMode}
            key={sidebarMode}
            ref={sidebarBody}
            onScroll={
              sidebarMode === "files"
                ? (e) => {
                    fileScroll.current = {
                      top: e.currentTarget.scrollTop,
                      path: activeDocumentPath,
                    };
                  }
                : undefined
            }
            id="sidebar-panel"
            onContextMenu={(event) => {
              if (sidebarMode !== "files" || workspaces.length === 0) return;
              const rootPath = workspace?.path ?? workspaces[0]?.selection.path;
              if (!rootPath) return;
              event.preventDefault();
              event.stopPropagation();
              setWorkspaceContextRequest({
                rootPath,
                x: event.clientX,
                y: event.clientY,
                id: ++workspaceContextRequestId.current,
              });
            }}
            role="tabpanel"
          >
            {sidebarMode === "marks" ? (
              <MarksPanel
                currentPath={activeDocumentPath}
                onCopyText={(text) =>
                  void copyText(text).then(
                    () => setStatus(zh ? "已复制原文" : "Text copied"),
                    () => setStatus({ error: t("outline.copyFailed") }),
                  )
                }
                zh={zh}
                marks={marks}
                stale={staleBookmark}
                onRebind={
                  activeSession?.path === staleBookmark?.path &&
                  pendingTab !== activeTab?.id
                    ? rebindSection
                    : undefined
                }
                onHighlight={
                  activeSession?.kind === "markdown" &&
                  !isUntitledPath(activeSession.path) &&
                  editorMode === "visual" &&
                  pendingTab !== activeTab?.id
                    ? () => {
                        const root = activeEditorHost.current?.querySelector(
                          ".visual-markdown-editor .ProseMirror",
                        );
                        return root ? highlightSelection(root, activeSession) : false;
                      }
                    : undefined
                }
                onBookmark={
                  activeSession?.kind === "markdown" &&
                  !isUntitledPath(activeSession.path) &&
                  pendingTab !== activeTab?.id
                    ? bookmarkCurrentSection
                    : undefined
                }
                onCopy={copyMark}
                onToggle={toggleMark}
                onExcerpt={createExcerpt}
                onNote={(mark, note) =>
                  setMarks((current) =>
                    current.map((m) =>
                      m === mark ? { ...m, note: note || undefined } : m,
                    ),
                  )
                }
                destinations={editorGroups.flatMap((group) => {
                  const tab = group.activeTab;
                  const session = tab && appState.sessions[tab.current.documentId];
                  return tab &&
                    session?.kind === "markdown" &&
                    !readingMode &&
                    !locks.has(tab.id) &&
                    !session.externalChange &&
                    pendingTab !== tab.id
                    ? [{ id: tab.id, path: session.path }]
                    : [];
                })}
                onAppend={(mark, id) => collectMarks([mark], id)}
                onCollect={collectMarks}
                onOpenNote={readingMode ? undefined : () => void openSingleFile()}
                onNavigate={(mark) =>
                  void openDocument(
                    mark.path,
                    "current",
                    mark.anchor || undefined,
                    undefined,
                    {
                      markdownLink: true,
                      highlightFrom: mark.selection?.from,
                      bookmark: mark.selection ? undefined : mark,
                      onHighlightResolved: mark.selection
                        ? (found) => {
                            setStaleBookmark((old) =>
                              found ? (old === mark ? undefined : old) : mark,
                            );
                            if (!found)
                              setStatus({
                                error: zh
                                  ? "原文已变化，已保留划线原文"
                                  : "Text changed. The saved quote was kept.",
                              });
                          }
                        : undefined,
                    },
                  )
                }
              />
            ) : sidebarMode === "search" && searchWorkspaces ? (
              !workspaceSearchVisible && (
                <WorkspaceSearchPanel
                  historyLimit={settings.searchHistoryLimit}
                  locale={locale}
                  onViewStateChange={setWorkspaceSearchViewState}
                  workspaces={searchRoots}
                  appearanceFor={appearanceFor}
                  search={searchWorkspaces}
                  viewState={workspaceSearchViewState}
                  onDock={showWorkspaceSearch}
                  draftsSearch={draftsSearch}
                  onOpen={openSearchMatch}
                  onClose={() => setSidebarMode("files")}
                  onOpenWorkspace={() => void openWorkspace()}
                />
              )
            ) : sidebarMode === "files" ? (
              <>
                {settings.showNotebookCovers && (
                  <NotebookShelf
                    files={workspaceHistory.recentFiles}
                    coverStyle={settings.coverStyle}
                    activePath={activeDocumentPath}
                    label={zh ? "最近笔记" : "Recent notes"}
                    onOpen={(path) => void openDocument(path, "newForeground")}
                  />
                )}
                {settings.showFavorites && (
                  <FavoritesPanel
                    paths={favorites}
                    activePath={activeSession?.path}
                    locale={locale}
                    inspectPaths={inspectFavoritePaths}
                    onHide={() => updateSettings({ showFavorites: false })}
                    onOpen={(path) =>
                      openDocument(path, "current", undefined, undefined, {
                        treePreview: true,
                      })
                    }
                    onRemove={(path) =>
                      setFavorites((current) => toggleFavorite(current, path))
                    }
                  />
                )}
                {workspaces.length > 0 ? (
                  <div className="workspace-roots">
                    {workspaces.map((item) => {
                      const isActive = item.selection.path === workspace?.path;
                      if (focusedRoot && !isActive) return null;
                      return (
                        <section
                          className={
                            isActive
                              ? "workspace-root workspace-root--active"
                              : "workspace-root"
                          }
                          key={item.selection.path}
                        >
                          <WorkspaceTree
                            appearance={appearanceFor(item.selection.path)}
                            onStyle={() => editWorkspaceStyle(item.selection)}
                            views={treeViews}
                            favoritePaths={settings.showFavorites ? favorites : undefined}
                            onFavoriteFolder={
                              settings.showFavorites
                                ? (paths) => {
                                    const added = paths.filter(
                                      (path) => !isFavorite(favorites, path),
                                    );
                                    const next = normalizeFavorites(
                                      [...favorites, ...added],
                                      adapter.kind === "demo",
                                    );
                                    if (next.length !== favorites.length + added.length) {
                                      setStatus(favoriteCopy.limit);
                                      return;
                                    }
                                    setFavorites(next);
                                    setStatus(
                                      zh
                                        ? `已新增 ${added.length} 篇收藏`
                                        : `Added ${added.length} favorites`,
                                    );
                                  }
                                : undefined
                            }
                            onToggleFavorite={
                              settings.showFavorites ? toggleFileFavorite : undefined
                            }
                            showHidden={getWorkspaceShowHidden(
                              workspaceHistory,
                              item.selection.path,
                            )}
                            mode={getWorkspaceTreeMode(
                              workspaceHistory,
                              item.selection.path,
                            )}
                            onModeChange={(path, mode) =>
                              void changeWorkspaceView(path, { mode })
                            }
                            onAttachmentHint={hintAttachment}
                            onAttachment={(node) =>
                              void openTreeAttachment(item.selection.path, node)
                            }
                            onShowHiddenChange={(path, showHidden) =>
                              void changeWorkspaceView(path, { showHidden })
                            }
                            onCleanupImages={
                              adapter.scanUnusedImages && adapter.trashUnusedImages
                                ? setCleanupRoot
                                : undefined
                            }
                            onImageSettings={() =>
                              setImageSettingsWorkspace(item.selection)
                            }
                            actionLabels={{
                              collapseWorkspace: t("workspace.collapse"),
                              expandWorkspace: t("workspace.expand"),
                              closeWorkspace: t("workspace.close"),
                              copyPath: t("workspace.copyPath"),
                              deleteItem: t("workspace.delete"),
                            }}
                            activePath={
                              activeDocumentWorkspacePath === item.selection.path
                                ? activeSession?.path
                                : undefined
                            }
                            ariaLabel={`${t("workspace.tree")} · ${item.selection.name}`}
                            contextMenuRequest={
                              workspaceContextRequest?.rootPath === item.selection.path
                                ? workspaceContextRequest
                                : undefined
                            }
                            nodes={item.nodes}
                            onContextMenuRequestHandled={(id) =>
                              setWorkspaceContextRequest((current) =>
                                current?.id === id ? null : current,
                              )
                            }
                            onActivateWorkspace={activateWorkspace}
                            onCloseWorkspace={() => removeWorkspace(item.selection)}
                            onCopyPath={copyPath}
                            nestedRoots={workspaces.map((w) => w.selection.path)}
                            onMoveFile={
                              adapter.moveWorkspaceMarkdown && !readingMode
                                ? async (node, directory) => {
                                    try {
                                      await renameWorkspaceEntry(
                                        item.selection,
                                        node,
                                        node.name,
                                        directory,
                                      );
                                    } catch (error) {
                                      setStatus({ error: readableError(error) });
                                    }
                                  }
                                : undefined
                            }
                            onDuplicate={
                              adapter.duplicateWorkspaceFile && !readingMode
                                ? (node, name) =>
                                    createWorkspaceFile(
                                      item.selection,
                                      node.path,
                                      name,
                                      node,
                                    )
                                : undefined
                            }
                            onCreateFile={(directoryPath, requestedFileName) =>
                              createWorkspaceFile(
                                item.selection,
                                directoryPath,
                                requestedFileName,
                              )
                            }
                            onCreateFolder={
                              adapter.createWorkspaceFolder
                                ? (directoryPath, folderName) =>
                                    createWorkspaceFolder(
                                      item.selection,
                                      directoryPath,
                                      folderName,
                                    )
                                : undefined
                            }
                            onRename={
                              adapter.renameWorkspaceEntry
                                ? (node, name) =>
                                    renameWorkspaceEntry(item.selection, node, name)
                                : undefined
                            }
                            onDeleteRequested={(node) =>
                              requestWorkspaceDelete(item.selection, node)
                            }
                            onOpen={(path) => {
                              activateWorkspace(item.selection.path);
                              void openDocument(path, "current", undefined, undefined, {
                                treePreview: true,
                              });
                            }}
                            onOpenPermanent={(path) => {
                              activateWorkspace(item.selection.path);
                              void openDocument(path, "current", undefined, undefined, {
                                treePreview: true,
                                keepOpen: true,
                              });
                            }}
                            onOpenInNewTab={(path) => {
                              activateWorkspace(item.selection.path);
                              void openDocument(path, "newForeground");
                            }}
                            onQuickOpen={(directory) => {
                              setQuickScope(directory);
                              activateWorkspace(item.selection.path);
                              setQuickOpenQuery("");
                              setTabsOnly(false);
                              setQuickOpenVisible(true);
                            }}
                            onReveal={revealInFileManager}
                            rootActive={isActive}
                            rootName={item.selection.name}
                            rootParent={workspaceCaptions.get(item.selection.path)}
                            rootPath={item.selection.path}
                          />
                        </section>
                      );
                    })}
                  </div>
                ) : (
                  <div className="sidebar-empty">
                    <FolderIcon className="sidebar-empty__icon" />
                    <p className="sidebar-empty__title">{t("sidebar.noWorkspace")}</p>
                    {sidebarFolder && (
                      <button
                        className="sidebar-empty__action"
                        disabled={busy}
                        onClick={() => void openFolderAsWorkspace(sidebarFolder)}
                        aria-description={sidebarFolder.path}
                        type="button"
                      >
                        {t("workspace.openContainingFolder")}
                      </button>
                    )}
                    <button
                      className="sidebar-empty__action"
                      onClick={() => void openWorkspace()}
                      type="button"
                    >
                      {t("welcome.openWorkspace")}
                    </button>
                  </div>
                )}
              </>
            ) : activeSession?.kind === "markdown" && activeTab ? (
              <Outline
                maxDepth={settings.outlineDepth}
                views={outlineViews}
                tabId={activeTab.id}
                editorKey={activeSession.editorKey}
                key={activeTab.id + ":" + activeSession.editorKey}
                locale={locale}
                host={
                  pendingTab === activeTab.id && editorMode === "visual"
                    ? undefined
                    : activeEditorHost
                }
                mode={editorMode}
                emptyLabel={t("outline.noHeadings")}
                label={t("outline.document")}
                lineLabel={outlineLineLabel}
                copyLabel={t("outline.copySection")}
                onMark={toggleMark}
                onCopyLink={copyMark}
                path={isUntitledPath(activeSession.path) ? undefined : activeSession.path}
                marked={marksByPath.get(activeSession.path)}
                onCopySection={copySection}
                markdown={activeSession.text}
                onNavigate={navigateOutline}
                onMoveFailed={
                  readingMode || activeLocked || pendingTab === activeTab.id
                    ? undefined
                    : outlineMoveFailed
                }
              />
            ) : (
              <div className="sidebar-empty">
                <OutlineIcon className="sidebar-empty__icon" />
                <p className="sidebar-empty__title">{t("sidebar.noOutline")}</p>
                <p>{t("sidebar.noOutlineDetail")}</p>
              </div>
            )}
          </div>

          <div className="sidebar__footer">
            <span>
              {workspaces.length > 0
                ? t("sidebar.documents", { count: allWorkspaceFiles.length })
                : t("sidebar.localWorkspace")}
            </span>
            {activeSession?.kind === "markdown" &&
              workspaces.length > 0 &&
              !isUntitledPath(activeSession.path) && (
                <button
                  className="sidebar__backlinks"
                  type="button"
                  onClick={() => {
                    setCheckingLinks(false);
                    setBacklinkPath(activeSession.path);
                  }}
                >
                  {locale === "zh-CN" ? "反向引用" : "Backlinks"}
                </button>
              )}
            <span
              className="sidebar__privacy"
              title={adapter.kind === "demo" ? undefined : t("status.localFilesHint")}
            >
              {adapter.kind === "demo" ? t("sidebar.demo") : t("status.localFiles")}
            </span>
          </div>
        </aside>
      )}

      <main
        className="main-viewport"
        onClick={handleEditorClick}
        onPointerOut={handleEditorPointerOut}
        onPointerOver={handleEditorPointerOver}
      >
        <RestoreNotice
          locale={locale}
          entries={restoreDismissed ? [] : restoreIssues}
          pendingPaths={restorePending}
          onRelocate={
            sessionRestored && workspaceRestored
              ? (entry) => void retryRestore(entry, true)
              : undefined
          }
          onRetry={(entry) => void retryRestore(entry)}
          onForget={forgetRestore}
          onChooseWorkspace={() => void openWorkspace()}
          onDismiss={() => {
            recoveryRequest.current++;
            setRestoreDismissed(true);
          }}
        />
        <div className="workspace-panes">
          <section className="workspace-pane workspace-pane--primary">
            <EditorGroupLayout
              groups={editorGroups}
              focusedGroupId={appState.activeEditorGroupId}
              draggedTabId={draggedTabId}
              groupLabel={(index) => t("groups.editor", { index })}
              resizeLabel={(index) => t("groups.resize", { index })}
              dropLabel={t("groups.dropTab")}
              onActivateGroup={(groupId) => commitAction(activateEditorGroup(groupId))}
              onMoveTab={(tabId, groupId) => commitAction(moveTabToGroup(tabId, groupId))}
              onDragTabChange={setDraggedTabId}
              renderTabs={(group, index) => (
                <EditorGroupTabs
                  groupId={group.id}
                  tabs={group.tabs.map((tab) => ({
                    id: tab.id,
                    path: tab.current.path,
                    dirty: tabDirtyDocumentIds(appState, tab).length > 0,
                    preview: tab.preview,
                    locked: locks.has(tab.id),
                    lockAction: {
                      label: locks.has(tab.id)
                        ? zh
                          ? "解除标签只读"
                          : "Unlock tab"
                        : zh
                          ? "仅此标签只读"
                          : "Lock this tab",
                      run: () => toggleTabLock(tab.id),
                    },
                    externalWarning: appState.sessions[tab.current.documentId]
                      ?.externalChange
                      ? locale === "zh-CN"
                        ? "外部文件发生变化"
                        : "File changed on disk"
                      : undefined,
                  }))}
                  activeTabId={group.activeTab?.id ?? null}
                  focused={appState.activeEditorGroupId === group.id}
                  destinations={editorGroups.map((item, destinationIndex) => ({
                    id: item.id,
                    label: t("groups.name", { index: destinationIndex + 1 }),
                  }))}
                  draggedTabId={draggedTabId}
                  onDragTabChange={setDraggedTabId}
                  onActivate={selectOpenTab}
                  onListTabs={visibleTabs > 1 ? openTabsList : undefined}
                  listLabel={locale === "zh-CN" ? "已打开的标签页" : "Open tabs"}
                  onClose={(tabId) => {
                    requestTabClose([tabId]);
                  }}
                  onCloseMultiple={(tabId, scope) =>
                    requestTabClose(tabsToClose(appStateRef.current, tabId, scope))
                  }
                  onNew={readingMode ? undefined : () => newDocument("markdown", group.id)}
                  fileActions={tabFileActions}
                  onKeepOpen={(tabId) => commitAction(keepTabOpen(tabId))}
                  onSplitRight={(tabId) =>
                    commitAction(
                      moveTabRight(tabId, `editor-group-${groupCounter.current++}`),
                    )
                  }
                  onMove={(tabId, targetGroupId, beforeTabId) =>
                    commitAction(moveTabToGroup(tabId, targetGroupId, beforeTabId))
                  }
                  labels={{
                    rail:
                      editorGroups.length === 1
                        ? t("tabs.label")
                        : t("groups.tabs", { index: index + 1 }),
                    start: t("tabs.start"),
                    newTab: t("tabs.new"),
                    unsaved: t("tabs.unsaved"),
                    closeTab: (name) => t("tabs.close", { name }),
                    tabActions: t("tabs.actions"),
                    splitRight: t("tabs.splitRight"),
                    keepOpen: t("tabs.keepOpen"),
                    previewHint: t("tabs.previewHint"),
                    moveTo: (label) => t("tabs.moveToGroup", { group: label }),
                    close: t("common.close"),
                    closeAll: focusedRoot
                      ? zh
                        ? "关闭当前工作区的标签页"
                        : "Close workspace tabs"
                      : t("tabs.closeAll"),
                    closeLeft: t("tabs.closeLeft"),
                    closeRight: t("tabs.closeRight"),
                  }}
                />
              )}
              renderTab={renderTabEditor}
              renderEmpty={(groupId) => (
                <Welcome
                  adapterKind={adapter.kind}
                  busy={busy}
                  onNewDocument={
                    readingMode ? undefined : () => newDocument("markdown", groupId)
                  }
                  onOpenFile={() => void openSingleFile()}
                  onOpenWorkspace={() => void openWorkspace()}
                />
              )}
            />
          </section>
        </div>

        {quickOpenVisible && (
          <QuickOpen
            files={quickOpenFiles}
            workspaces={workspaces}
            multipleRoots={workspaces.length > 1}
            tabsOnly={tabsOnly}
            query={tabsOnly ? tabQuery : quickOpenQuery}
            scope={quickScope ? fileName(quickScope) : undefined}
            onExpand={openGlobalQuick}
            onLayouts={
              adapter.kind === "tauri" && !busy && sessionRestored && workspaceRestored
                ? () => {
                    setQuickOpenVisible(false);
                    setLayoutsOpen(true);
                  }
                : undefined
            }
            onQuery={tabsOnly ? setTabQuery : setQuickOpenQuery}
            onDismiss={() => setQuickOpenVisible(false)}
            onOpen={async ({ node, tabId }) => {
              if (tabId) {
                selectOpenTab(tabId);
                return;
              }
              // openDocument activates the owning root after a successful read.
              let failure: string | undefined;
              await openDocument(node.path, "current", undefined, undefined, {
                onOpenError: (message) => {
                  failure = message;
                },
              });
              return failure;
            }}
          />
        )}

        {localPreview && (
          <aside
            aria-label={locale === "zh-CN" ? "本地文件预览" : "Local file preview"}
            className="local-file-preview-popover"
            onPointerEnter={clearLocalPreviewTimer}
            onPointerLeave={() => {
              clearLocalPreviewTimer();
              localPreviewTimerRef.current = window.setTimeout(closeLocalPreview, 180);
            }}
            style={{
              left: Math.max(12, Math.min(localPreview.left, window.innerWidth - 692)),
              top: Math.max(64, Math.min(localPreview.top, window.innerHeight - 700)),
            }}
          >
            {localPreview.loading ? (
              <div className="local-file-preview-popover__message" role="status">
                {locale === "zh-CN" ? "正在读取本地文件…" : "Reading local file…"}
              </div>
            ) : localPreview.preview ? (
              <CodeFilePreview
                codeWrap={settings.codeWrap}
                content={localPreview.preview.content}
                language={localPreview.preview.language}
                locale={locale}
                onOpenFile={() => {
                  const preview = localPreview.preview;
                  if (!preview) return;
                  closeLocalPreview();
                  void openDocument(
                    preview.path,
                    "newForeground",
                    undefined,
                    preview.targetLine,
                  );
                }}
                onOpenSide={() => {
                  const preview = localPreview.preview;
                  if (preview) void openLocalPreviewOnRight(preview);
                }}
                path={localPreview.preview.path}
                showLineNumbers={settings.showCodeLineNumbers}
                startLine={localPreview.preview.startLine}
                targetLine={localPreview.preview.targetLine}
                variant="popover"
              />
            ) : (
              <div className="local-file-preview-popover__message local-file-preview-popover__message--error">
                {localPreview.error ??
                  (locale === "zh-CN" ? "无法预览这个文件" : "Unable to preview this file")}
              </div>
            )}
          </aside>
        )}

        {visual && (
          <VisualViewer
            key={`${visual.kind}:${visual.source}`}
            visual={visual}
            onClose={() => setVisual(null)}
          />
        )}
      </main>

      {templateVisible && (
        <TemplateDialog
          locale={locale}
          library={templateLibrary}
          currentMarkdown={
            activeSession?.kind === "markdown" && activeSession.mode === "normal"
              ? activeSession.text
              : undefined
          }
          onClose={() => setTemplateVisible(false)}
          onSelect={(template) => {
            setTemplateVisible(false);
            newDocument("markdown", undefined, template);
          }}
        />
      )}
      {backlinkPath && backlinkPath === activeDocumentPath && (
        <Backlinks
          name={fileName(backlinkPath)}
          locale={locale}
          inspect={checkingLinks}
          scan={checkingLinks ? inspectCurrentLinks : scanBacklinks}
          onClose={() => setBacklinkPath(null)}
          onOpen={(link) => {
            setBacklinkPath(null);
            if (
              checkingLinks &&
              activeSession &&
              activeTab &&
              link.path === activeSession.path
            ) {
              const position = sourcePositionAtLine(
                activeSession.text,
                link.line,
                link.column,
              );
              setEditorRevealForTab(activeTab.id, {
                documentId: activeSession.id,
                position,
                semanticPosition: semanticPositionFromMarkdown(
                  activeSession.text,
                  position,
                ),
                requestId: revealCounter.current++,
              });
              return;
            }
            void openDocument(link.path, "current", undefined, link.line, {
              treePreview: true,
              searchColumn: link.column,
              searchHit: link.hit,
            });
          }}
        />
      )}
      {workspaceSearchVisible && searchWorkspaces && (
        <WorkspaceSearchDialog
          onDock={() => {
            setSidebarCollapsed(false);
            setSidebarMode("search");
            setWorkspaceSearchVisible(false);
          }}
          historyLimit={settings.searchHistoryLimit}
          locale={locale}
          onViewStateChange={setWorkspaceSearchViewState}
          workspaces={searchRoots}
          appearanceFor={appearanceFor}
          search={searchWorkspaces}
          viewState={workspaceSearchViewState}
          draftsSearch={draftsSearch}
          onOpen={(match) => {
            setWorkspaceSearchVisible(false);
            openSearchMatch(match);
          }}
          onOpenWorkspace={() => {
            setWorkspaceSearchVisible(false);
            void openWorkspace();
          }}
          onClose={() => setWorkspaceSearchVisible(false)}
        />
      )}
      {layoutsOpen && (
        <LayoutDialog
          zh={zh}
          onClose={() => {
            recoveryRequest.current++;
            setLayoutsOpen(false);
          }}
          capture={() => {
            const state = appStateRef.current;
            const snapshot = buildSessionSnapshot(state, {
              workspacePaths: [],
              activeWorkspacePath: null,
            });
            return snapshot.groups.reduce((n, g) => n + g.tabs.length, 0) ===
              state.tabOrder.length
              ? snapshot
              : null;
          }}
          isOpen={(snapshot) => !!findOpenLayout(appState, snapshot)}
          onOpen={async (snapshot, mode) => {
            if (mode !== "append") {
              const match = findOpenLayout(appStateRef.current, snapshot);
              if (match) {
                if (match.tabId) selectOpenTab(match.tabId);
                else commitAction(activateEditorGroup(match.groupId));
                return null;
              }
              if (mode === "locate")
                return zh ? "分屏已变化，请重试" : "Layout changed. Try again.";
            }
            const live = appStateRef.current;
            const groups = live.editorGroups.filter(
              (g) => g.tabIds.length || g.keepEmpty,
            ).length;
            const tabs = snapshot.groups.reduce((n, g) => n + g.tabs.length, 0);
            if (groups + snapshot.groups.length > MAX_SESSION_GROUPS)
              return zh
                ? `当前 ${groups} 组，最多可打开 ${MAX_SESSION_GROUPS} 组`
                : `${groups} groups open. Limit: ${MAX_SESSION_GROUPS}.`;
            if (live.tabOrder.length + tabs > MAX_SESSION_TABS)
              return zh
                ? `当前 ${live.tabOrder.length} 个标签，最多可打开 ${MAX_SESSION_TABS} 个`
                : `${live.tabOrder.length} tabs open. Limit: ${MAX_SESSION_TABS}.`;
            const request = ++recoveryRequest.current;
            const valid = () =>
              request === recoveryRequest.current &&
              !nativeCloseCommittedRef.current &&
              !renameInFlight.current;
            const restored = await reopenSessionSnapshot(snapshot, adapter, valid);
            if (!restored || !valid())
              return zh ? "窗口已变化，请重试" : "Window changed. Try again.";
            if (restored.skippedPaths.length)
              return (
                (zh ? "以下文件不可用，未打开分屏 " : "Layout unavailable. Check ") +
                restored.skippedPaths.slice(0, 4).join(" · ")
              );
            const state = appStateRef.current;
            const next = commitAction({
              type: "session/add-layout",
              state: restored.state,
              prefix: "layout-" + groupCounter.current++ + "-",
            });
            if (next === state) return zh ? "未能打开分屏" : "Cannot open layout";
            return null;
          }}
        />
      )}
      {versionsOpen && (
        <VersionDialog
          current={activeSession?.text}
          path={activeDocumentPath}
          zh={zh}
          onClose={() => setVersionsOpen(false)}
          onRestore={(value) => {
            setVersionsOpen(false);
            newDocument("markdown", undefined, {
              id: "local-version",
              title: zh ? "历史版本" : "Recovered",
              description: "",
              markdown: value,
            });
          }}
        />
      )}
      {cleanupRoot && (
        <UnusedImages
          root={cleanupRoot}
          workspaceName={
            workspaces.find((item) => item.selection.path === cleanupRoot)?.selection.name
          }
          adapter={adapter}
          zh={zh}
          close={() => setCleanupRoot(undefined)}
          scope={() => {
            const paths = workspacesRef.current.map((w) => w.selection.path);
            if (
              !paths.includes(cleanupRoot) ||
              saveQueuesRef.current.size ||
              pendingImageWrites.current ||
              [...composingEditors.current.values()].some((el) => isActiveEditorSurface(el))
            )
              return;
            return {
              roots: [cleanupRoot, ...paths.filter((p) => p !== cleanupRoot)],
              openTexts: Object.values(appStateRef.current.sessions)
                .filter((s) => s.kind === "markdown")
                .map((s) => s.text),
            };
          }}
        />
      )}
      {inventory && (
        <NoteImages
          request={inventory}
          zh={zh}
          adapter={adapter}
          copy={copyPath}
          reveal={revealInFileManager}
          close={(count) => {
            setInventory(null);
            if (count)
              setStatus(
                zh
                  ? "已归集 " + count + " 张图片，原图保留"
                  : "Collected " + count + " images. Originals kept.",
              );
          }}
        />
      )}
      {imageChoice && <ImageCollection choice={imageChoice} zh={zh} />}
      {exportFormat && (
        <ExportDialog
          key={activeSession?.editorKey}
          chapters={Array.from(
            new Set(appState.tabOrder.map((id) => appState.tabs[id]!.current.documentId)),
          ).flatMap((id) => {
            const session = appState.sessions[id];
            return session &&
              session.kind === "markdown" &&
              session.mode !== "sourceOnly" &&
              session.id !== activeSession?.id &&
              !isUntitledPath(session.path)
              ? [
                  {
                    title: fileName(session.path).replace(/\.(md|markdown)$/iu, ""),
                    documentPath: session.path,
                    content: session.text,
                  },
                ]
              : [];
          })}
          content={activeSession?.text}
          path={
            activeDocumentPath && !isUntitledPath(activeDocumentPath)
              ? activeDocumentPath
              : undefined
          }
          locale={locale}
          initialFormat={exportFormat}
          pdfAvailable={Boolean(adapter.exportPdf && getPlatform() === "mac")}
          onClose={() => setExportFormat(null)}
          onExport={(format, allowRemoteImages, extras) => {
            setExportFormat(null);
            void exportActiveDocument(format, allowRemoteImages, extras);
          }}
        />
      )}
      {mobileAccessAvailable ? (
        <MobileAccessDialog
          errorMessage={mobileAccessError}
          labels={mobileAccessLabels}
          onClose={closeMobileAccess}
          onCopyAddress={copyText}
          onPortChange={updateMobileAccessPort}
          onRefresh={refreshMobileAccess}
          onSelectionChange={setMobileAccessSelection}
          onStart={startMobileAccess}
          onStop={stopMobileAccess}
          open={mobileAccessVisible}
          port={mobileAccessPort}
          selectedWorkspaceIds={mobileAccessSelection}
          serverInfo={mobileAccessServerInfo}
          status={mobileAccessStatus}
          workspaces={workspaces.map(({ selection }) => ({
            id: selection.path,
            name: selection.name,
            detail: selection.path,
          }))}
        />
      ) : null}
      <SettingsDialog
        open={settingsVisible}
        initialSection={
          settingsPage && settingsPage !== "default" ? settingsPage : undefined
        }
        onClose={() => setSettingsPage(null)}
        onAbout={openAbout}
        workspaceName={workspace?.name}
        onImages={
          workspace
            ? () => {
                setSettingsPage(null);
                setImageSettingsWorkspace(workspace);
              }
            : undefined
        }
      />
      {helpTopic && (
        <HelpDialog initialTopic={helpTopic} onClose={() => setHelpTopic(null)} />
      )}
      {aboutVisible && (
        <AboutDialog
          onCheckForUpdate={adapter.checkForUpdate?.bind(adapter)}
          onClose={() => setAboutVisible(false)}
          onOpenExternalUrl={adapter.openExternalUrl?.bind(adapter)}
        />
      )}
      {availableUpdate &&
        updatePromptReady &&
        !pendingCloseRequest &&
        !pendingWorkspaceDelete &&
        !cleanupRoot &&
        !imageSettingsWorkspace &&
        !settingsVisible &&
        !aboutVisible &&
        !helpVisible &&
        !mobileAccessVisible &&
        !templateVisible &&
        !backlinkPath &&
        !workspaceSearchVisible &&
        !exportFormat &&
        !visual &&
        !quickOpenVisible &&
        !moreMenuVisible &&
        !workspaceMenuVisible &&
        !contextMenu.open && (
          <UpdateDialog
            update={availableUpdate}
            onClose={() => {
              setUpdatePromptReady(false);
              setAvailableUpdate(null);
            }}
            onSkip={(version) => {
              saveSkippedUpdateVersion(version);
              setUpdatePromptReady(false);
              setAvailableUpdate(null);
            }}
            onOpenRelease={(url) => {
              if (!adapter.openExternalUrl) {
                return Promise.reject(new Error("External browser unavailable"));
              }
              return adapter.openExternalUrl(url);
            }}
          />
        )}
      {styleTarget && (
        <WorkspaceStyle
          zh={zh}
          name={styleTarget.name}
          parent={workspaceCaptions.get(styleTarget.path)}
          initial={appearanceFor(styleTarget.path)}
          onClose={closeWorkspaceStyle}
          onApply={(appearance) => {
            setWorkspaceHistory((current) =>
              setWorkspaceAppearance(current, styleTarget.path, appearance),
            );
            closeWorkspaceStyle();
          }}
        />
      )}
      {imageSettingsWorkspace && (
        <WorkspaceImageSettingsDialog
          key={imageSettingsWorkspace.path}
          workspaceName={imageSettingsWorkspace.name}
          imageDirectoryPath={getWorkspaceImageDirectory(
            workspaceHistory,
            imageSettingsWorkspace.path,
          )}
          labels={{
            title: t("workspaceImages.title"),
            description: t("workspaceImages.description"),
            sameDirectory: t("workspaceImages.sameDirectory"),
            sameDirectoryDescription: t("workspaceImages.sameDirectoryDescription"),
            customDirectory: t("workspaceImages.customDirectory"),
            customDirectoryDescription: t("workspaceImages.customDirectoryDescription"),
            directoryPath: t("workspaceImages.directoryPath"),
            chooseDirectory: t("workspaceImages.chooseDirectory"),
            chooseDirectoryHint: t("workspaceImages.chooseDirectoryHint"),
            chooseDirectoryError: t("workspaceImages.chooseDirectoryError"),
            cancel: t("workspaceImages.cancel"),
            save: t("workspaceImages.save"),
          }}
          onChooseDirectory={() =>
            adapter.pickImageDirectory
              ? adapter.pickImageDirectory(locale)
              : Promise.reject(new Error("Directory chooser unavailable"))
          }
          onSave={(directoryPath) => {
            const nextHistory = setWorkspaceImageDirectory(
              workspaceHistoryRef.current,
              imageSettingsWorkspace.path,
              directoryPath,
            );
            workspaceHistoryRef.current = nextHistory;
            setWorkspaceHistory(nextHistory);
            setStatus(
              t("status.workspaceImagesSaved", { name: imageSettingsWorkspace.name }),
            );
            setImageSettingsWorkspace(null);
          }}
          onClose={() => setImageSettingsWorkspace(null)}
        />
      )}
      {renamePrompt && <RenameLinksDialog prompt={renamePrompt} />}
      {pendingCloseRequest && (
        <UnsavedCloseDialog
          dirtyPaths={closingDirtyDocumentIds(appState, pendingCloseRequest).flatMap(
            (id) => (appState.sessions[id] ? [appState.sessions[id].path] : []),
          )}
          kind={
            pendingCloseRequest.kind === "window"
              ? "window"
              : pendingCloseRequest.tabIds.length === 1
                ? "tab"
                : "tabs"
          }
          busy={closeSaveBusy}
          error={closeSaveError ? (saveFailure?.error ?? closeSaveError) : null}
          onCancel={cancelPendingClose}
          onConfirm={confirmPendingClose}
          onDiscardOne={discardPendingCloseOne}
          onSave={(all) => void savePendingClose(all)}
        />
      )}
      {pendingWorkspaceDelete && (
        <WorkspaceDeleteDialog
          busy={busy}
          onCancel={cancelWorkspaceDelete}
          onConfirm={() => void confirmWorkspaceDelete()}
          pending={pendingWorkspaceDelete}
        />
      )}
      <EditorContextMenu
        selectionActions={
          selectedMark === "tooLong"
            ? [
                {
                  label: zh ? "划线和摘录最多 2,000 字" : "Select up to 2,000 characters",
                  run: () =>
                    setStatus({ error: zh ? "请缩短选中文字" : "Shorten the selection" }),
                },
              ]
            : selectedMark
              ? [
                  {
                    label: marks.some((m) => sameMark(m, selectedMark))
                      ? zh
                        ? "移除划线"
                        : "Remove highlight"
                      : zh
                        ? "划线并加入书签"
                        : "Highlight locally",
                    run: () => toggleMark(selectedMark),
                  },
                  ...(selectedMark.anchor
                    ? [
                        {
                          label: zh ? "收藏所在章节" : "Bookmark this section",
                          run: () => addSectionBookmark(selectedMark),
                        },
                      ]
                    : []),
                  {
                    label: zh ? "摘录到新笔记" : "Excerpt to new note",
                    run: () => createExcerpt(selectedMark),
                  },
                ]
              : []
        }
        actions={{
          revealImage: async ({ image }) => {
            if (image?.localPath) await revealInFileManager(image.localPath);
          },
        }}
        onClose={closeContextMenu}
        open={contextMenu.open}
        position={contextMenu.position}
        target={contextMenu.target}
        readOnly={contextMenu.readOnly}
      />

      <footer
        className="status-bar"
        role="status"
        aria-live="polite"
        data-failed={!!activeStatusFailure || undefined}
      >
        <span
          className={
            activeStatusFailure
              ? "status-bar__state status-bar__state--error"
              : "status-bar__state"
          }
          title={statusText}
        >
          {focusMode &&
          activeStatusFailure &&
          activeSession &&
          (activeSaveFailure || activeImagePasteFailure || activeExportFailure)
            ? fileName(activeSession.path) + " · "
            : null}
          {statusText}
        </span>
        {activeSession ? (
          <DocumentStatisticsStatus
            session={activeSession}
            modeLabel={
              readingMode
                ? t("toolbar.readingMode")
                : activeSession.kind === "text"
                  ? activeSession.language
                  : activeSession.mode === "sourceOnly"
                    ? t("status.sourceOnly")
                    : editorMode === "visual"
                      ? t("status.visualEditing")
                      : t("status.sourceEditing")
            }
          />
        ) : (
          <span>{t("status.localFirst")}</span>
        )}
        <span className="status-bar__app">
          {versionWarning && (
            <button
              type="button"
              onClick={() => {
                setVersionWarning(false);
                setVersionsOpen(true);
              }}
            >
              {zh ? "旧版本未归档" : "Version skipped"}
            </button>
          )}
          {!versionWarning && (
            <span className="control-caption">
              {t("app.name")} {APP_VERSION}
            </span>
          )}
        </span>
      </footer>
    </div>
  );
}
