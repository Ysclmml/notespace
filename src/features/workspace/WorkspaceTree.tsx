import { MenuBranch } from "../context-menu/MenuBranch";
import { ChoiceMenu } from "../../app/shell/ChoiceMenu";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type MouseEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { createPortal } from "react-dom";

import { useI18n } from "../../app/i18n";
import {
  ArrowRightIcon,
  CloseIcon,
  FolderIcon,
  SearchIcon,
  MenuIcon,
  PlusIcon,
} from "../../app/shell/icons";
import type { WorkspaceNode } from "../../infrastructure/tauri/desktopAdapter";
import { favoriteLabels, isFavorite } from "../favorites/favorites";
import { FileGlyph } from "./FileGlyph";
import { WorkspaceBadge } from "./WorkspaceStyle";
import type { TreeMode, WorkspaceAppearance } from "./workspaceHistory";
import { NoteName } from "./NoteName";
import { ambiguousNoteNames, normalizeWorkspaceFileName } from "./workspaceFileName";
import { revealLocationKey } from "./workspaceLocation";
import { pathAfterRename } from "./renameEntry";
import "./WorkspaceTree.css";

const folderGlyphs = [
  [
    /开发|研发|工程|项目|project|dev/iu,
    "#5967e9",
    "m4 7 8-4 8 4v10l-8 4-8-4zM4 7l8 4 8-4m-8 4v10",
  ],
  [
    /设计|产品|design/iu,
    "#a46ad7",
    "M4 4l13 3 4 9-5 5-9-4zM4 4l7 7m6 8 2-2M14 13a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z",
  ],
  [/代码|工具|源码|code|src|tools/iu, "#387cb0", "m8 8-4 4 4 4m8-8 4 4-4 4M14 5l-4 14"],
  [
    /文档|读书|规范|book|docs/iu,
    "#c16836",
    "M3 5q5-2 9 1 4-3 9-1v14q-5-2-9 1-4-3-9-1zM12 6v14",
  ],
  [/生活|随笔|日记|journal/iu, "#d77e38", "M5 19 7 9l7-6q8-1 6 7l-6 7zm-2 2 13-13m-5 5h6"],
  [/归档|资料|参考|archive/iu, "#69778b", "M3 5h18v4H3zm2 4v10h14V9m-9 4h4"],
] as const;

function folderTone(name: string, depth: number) {
  if (/^(?:src|main|java|code|frontend|lib(?:raries)?|源码|代码)$/iu.test(name))
    return "blue";
  if (
    /^(?:docs?|resources|assets|public|config|settings|conf|文档|资料|配置)$/iu.test(name)
  )
    return "ochre";
  if (/^(?:services?|api|tests?|deploy|mapper|repository|db|测试|部署)$/iu.test(name))
    return "teal";
  if (/^(?:dto|entity|model|data|数据)$/iu.test(name)) return "plum";
  return ["blue", "teal", "ochre", "plum"][depth % 4];
}

function TreeFolder({
  name,
  depth,
  expanded,
}: {
  name: string;
  depth: number;
  expanded: boolean;
}) {
  const tone = folderTone(name, depth);
  return (
    <svg
      className="workspace-tree__folder"
      data-tone={tone}
      aria-hidden="true"
      viewBox="0 0 20 20"
      stroke="currentColor"
      strokeWidth="1.35"
      strokeLinejoin="round"
    >
      <path d="M2 15.7V4.5Q2 3 3.5 3h4L10 5.5h6q1.5 0 1.5 1.5v8Q17.5 17 16 17H4q-2 0-2-1.3Z" />
      {expanded && (
        <path d="M2 15.7 4 9.5Q4.3 8.5 5.5 8.5h12q1.5 0 1.2 1.3L17 16q-.3 1-1.6 1H4q-2 0-2-1.3Z" />
      )}
    </svg>
  );
}

function FolderBadge({ name, expanded }: { name: string; expanded: boolean }) {
  const badge = folderGlyphs.find(([pattern]) => pattern.test(name));
  if (!badge) return <TreeFolder name={name} expanded={expanded} depth={0} />;
  const [, color, path] = badge;
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <rect width="24" height="24" rx="6" fill={color} />
      <path
        transform="translate(2 2) scale(.8333)"
        d={path}
        stroke="white"
        strokeWidth="1.7"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export interface WorkspaceTreeProps {
  readonly views?: Map<string, TreeViewState>;
  readonly nodes: readonly WorkspaceNode[];
  readonly rootPath: string;
  readonly rootName?: string;
  readonly appearance?: WorkspaceAppearance;
  readonly onStyle?: () => void;
  readonly rootParent?: string;
  readonly rootActive?: boolean;
  readonly showHidden?: boolean;
  readonly mode?: TreeMode;
  readonly onModeChange?: (path: string, mode: TreeMode) => void;
  readonly onAttachment?: (node: WorkspaceNode) => void;
  readonly onAttachmentHint?: (visible: boolean) => void;
  readonly activePath?: string;
  readonly favoritePaths?: readonly string[];
  readonly onFavoriteFolder?: (paths: string[]) => void;
  readonly onToggleFavorite?: (path: string) => void;
  readonly onOpen: (path: string) => void;
  readonly onOpenPermanent?: (path: string) => void;
  readonly onOpenInNewTab?: (path: string) => void;
  readonly onActivateWorkspace?: (rootPath: string) => void;
  readonly onCloseWorkspace?: (rootPath: string) => void | Promise<void>;
  readonly onShowHiddenChange?: (
    rootPath: string,
    showHidden: boolean,
  ) => void | Promise<void>;
  readonly onCleanupImages?: (rootPath: string) => void;
  readonly onImageSettings?: (rootPath: string) => void;
  readonly onCopyPath?: (path: string) => void | Promise<void>;
  readonly onCreateFile?: (directoryPath: string, fileName: string) => Promise<void>;
  readonly onCreateFolder?: (directoryPath: string, folderName: string) => Promise<void>;
  readonly onQuickOpen?: (directory: string) => void;
  readonly onRename?: (node: WorkspaceNode, name: string) => Promise<string>;
  readonly onDuplicate?: (node: WorkspaceNode, name: string) => Promise<void>;
  readonly onMoveFile?: (node: WorkspaceNode, destination: string) => Promise<void>;
  readonly nestedRoots?: readonly string[];
  readonly onDeleteRequested?: (node: WorkspaceNode) => void | Promise<void>;
  readonly onReveal?: (path: string) => void | Promise<void>;
  readonly actionLabels?: WorkspaceTreeActionLabels;
  readonly ariaLabel?: string;
  readonly contextMenuRequest?: {
    readonly x: number;
    readonly y: number;
    readonly id: number;
  };
  readonly onContextMenuRequestHandled?: (id: number) => void;
}

export interface WorkspaceTreeActionLabels {
  readonly collapseWorkspace: string;
  readonly expandWorkspace: string;
  readonly closeWorkspace: string;
  readonly copyPath: string;
  readonly deleteItem: string;
}

interface TreeContextMenu {
  readonly target:
    | { readonly kind: "root" }
    | {
        readonly kind: "node";
        readonly node: WorkspaceNode;
        readonly parentPath: string;
        readonly expanded?: boolean;
        readonly toggleExpanded?: () => void;
      };
  readonly x: number;
  readonly y: number;
  readonly trigger?: HTMLElement;
  readonly keyboard?: boolean;
}

interface CreatingEntry {
  readonly duplicate?: WorkspaceNode;
  readonly rename?: WorkspaceNode;
  readonly directoryPath: string;
  readonly kind: "file" | "folder";
}

export interface TreeViewState {
  readonly sort?: "name" | "modified";
  readonly rootExpanded: boolean;
  readonly expandedDirectories: Readonly<Record<string, boolean>>;
  readonly activePath?: string;
  readonly activeLocated: boolean;
  readonly revealRevision: number;
}

function activeFileAncestors(
  nodes: readonly WorkspaceNode[],
  activePath: string | undefined,
): readonly string[] | null {
  if (!activePath) return null;
  for (const node of nodes) {
    if (node.kind !== "directory") {
      if (node.path === activePath) return [];
      continue;
    }
    const ancestors = activeFileAncestors(node.children ?? [], activePath);
    if (ancestors) return [node.path, ...ancestors];
  }
  return null;
}

function isAttachment(node: WorkspaceNode) {
  return node.kind === "image" || node.kind === "office" || node.kind === "other";
}

function visibleTreeNodes(
  nodes: readonly WorkspaceNode[],
  showHidden: boolean,
  sort: TreeViewState["sort"],
  names: Intl.Collator,
  mode: TreeMode,
): readonly WorkspaceNode[] {
  return nodes
    .filter((node) => {
      if (!showHidden && node.name.startsWith(".")) return false;
      if (node.kind === "directory" || node.kind === "markdown") return true;
      return mode === "all" || (mode === "editable" && node.kind === "text");
    })
    .sort(
      (a, b) =>
        Number(b.kind === "directory") - Number(a.kind === "directory") ||
        (sort === "modified" ? (b.modifiedMs ?? 0) - (a.modifiedMs ?? 0) : 0) ||
        names.compare(a.name, b.name),
    )
    .map((node) =>
      node.kind === "directory"
        ? {
            ...node,
            children: visibleTreeNodes(node.children ?? [], showHidden, sort, names, mode),
          }
        : node,
    );
}

function filteredTree(
  nodes: readonly WorkspaceNode[],
  query: string,
  folds: Record<string, boolean>,
) {
  const expanded: Record<string, boolean> = {};
  function visit(items: readonly WorkspaceNode[]): WorkspaceNode[] {
    const result: WorkspaceNode[] = [];
    for (const node of items) {
      const matches = node.relativePath.toLocaleLowerCase().includes(query);
      if (node.kind !== "directory") {
        if (matches) result.push(node);
        continue;
      }
      const children = visit(node.children ?? []);
      if (matches || children.length) {
        result.push({ ...node, children });
        expanded[node.path] = folds[node.path] ?? true;
      }
    }
    return result;
  }
  return { nodes: visit(nodes), expanded };
}

interface TreeMenuItem {
  readonly icon?: React.ReactNode;
  readonly shortcut?: string;
  readonly label: string;
  readonly action: () => void | Promise<void>;
  readonly danger?: boolean;
  readonly checked?: boolean;
  readonly radio?: boolean;
  readonly separator?: boolean;
}

interface TreeMenuBranch {
  label: string;
  detail?: string;
  items: readonly TreeMenuItem[];
}
export function WorkspaceContextMenu({
  menu,
  groups,
  onClose,
  label,
  targetName,
  rootActions,
  appearance,
}: {
  readonly label?: string;
  readonly targetName?: string;
  readonly rootActions?: boolean;
  readonly appearance?: WorkspaceAppearance;
  readonly menu: Omit<TreeContextMenu, "target">;
  readonly groups: readonly (readonly (TreeMenuItem | TreeMenuBranch)[])[];
  readonly onClose: () => void;
}) {
  const { t } = useI18n();
  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ x: menu.x, y: menu.y });

  useLayoutEffect(() => {
    const element = menuRef.current;
    if (!element) return;
    const right =
      menu.trigger?.closest(".sidebar")?.getBoundingClientRect().right || window.innerWidth;
    element.style.maxWidth = right - 16 + "px";
    const bounds = element.getBoundingClientRect();
    setPosition({
      x: Math.max(8, Math.min(menu.x, right - bounds.width - 8)),
      y: Math.max(8, Math.min(menu.y, window.innerHeight - bounds.height - 8)),
    });
    // Pointer opening focuses the panel, not the first action. The blue row only
    // appears after an intentional hover or keyboard move.
    if (menu.keyboard)
      element
        .querySelector<HTMLButtonElement>("button:not(:disabled)")
        ?.focus({ preventScroll: true });
    else element.focus({ preventScroll: true });
  }, [menu]);

  useEffect(() => {
    const outside = (event: Event) => {
      if (!menuRef.current?.contains(event.target as Node)) onClose();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229 || event.key !== "Escape") return;
      event.preventDefault();
      const branch = menuRef.current?.querySelector<HTMLButtonElement>(
        '.menu-branch > button[aria-expanded="true"]',
      );
      if (branch) {
        branch.click();
        branch.focus({ preventScroll: true });
        return;
      }
      onClose();
      menu.trigger?.focus({ preventScroll: true });
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("contextmenu", outside, true);
    document.addEventListener("scroll", outside, true);
    document.addEventListener("keydown", escape);
    window.addEventListener("blur", onClose);
    window.addEventListener("resize", onClose);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("contextmenu", outside, true);
      document.removeEventListener("scroll", outside, true);
      document.removeEventListener("keydown", escape);
      window.removeEventListener("blur", onClose);
      window.removeEventListener("resize", onClose);
    };
  }, [menu, onClose]);

  const renderItem = (item: TreeMenuItem, restoreRoot = false) => (
    <button
      data-divider={item.separator || undefined}
      className={item.danger ? "workspace-tree__context-menu-danger" : undefined}
      key={item.label}
      onClick={() => {
        onClose();
        if (restoreRoot) {
          const trigger = menu.trigger;
          const root = trigger?.matches(".workspace-tree__root-header")
            ? trigger
            : trigger?.querySelector<HTMLElement>(".workspace-tree__root-header");
          root?.focus({ preventScroll: true });
        }
        void item.action();
      }}
      aria-checked={item.checked}
      role={
        item.radio
          ? "menuitemradio"
          : item.checked === undefined
            ? "menuitem"
            : "menuitemcheckbox"
      }
      tabIndex={-1}
      type="button"
    >
      {item.checked && (
        <svg className="workspace-tree__menu-check" aria-hidden="true" viewBox="0 0 16 16">
          <path
            d="m3 8 3.2 3.2L13 4.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}
      {rootActions && item.icon}
      {item.label}
      {item.shortcut && <kbd aria-hidden="true">{item.shortcut}</kbd>}
    </button>
  );
  return createPortal(
    <div
      aria-label={
        targetName
          ? t("workspace.fileActions") + " · " + targetName
          : (label ?? t("workspace.fileActions"))
      }
      className="workspace-tree__context-menu"
      data-root-actions={rootActions || undefined}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (event.key === "Tab") {
          onClose();
          return;
        }
        if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        const items = Array.from(
          event.currentTarget.querySelectorAll<HTMLButtonElement>(
            ":scope > [role=group] > button:enabled, :scope > [role=group] > .menu-branch > button:enabled",
          ),
        );
        const current = items.indexOf(document.activeElement as HTMLButtonElement);
        const next =
          event.key === "Home"
            ? 0
            : event.key === "End"
              ? items.length - 1
              : event.key === "ArrowDown"
                ? (current + 1) % items.length
                : current <= 0
                  ? items.length - 1
                  : current - 1;
        items[next]?.focus();
      }}
      ref={menuRef}
      role="menu"
      style={{ left: position.x, top: position.y }}
      tabIndex={-1}
    >
      {targetName && (
        <div aria-hidden="true" className="workspace-tree__menu-target">
          {appearance ? (
            <WorkspaceBadge
              className="workspace-tree__workspace-icon"
              appearance={appearance}
              fallback={appearance.mark}
            />
          ) : (
            <WorkspaceGlyph />
          )}
          <span dir="auto">{targetName}</span>
        </div>
      )}
      {groups
        .filter((group) => group.length > 0)
        .map((group, index) => (
          <div className="workspace-tree__context-group" key={index} role="group">
            {index > 0 && (
              <div className="workspace-tree__context-separator" role="separator" />
            )}
            {group.map((item) =>
              "items" in item ? (
                <MenuBranch
                  key={item.label}
                  icon={rootActions && <MenuIcon name="settings" />}
                  label={item.label}
                  detail={item.detail}
                >
                  {item.items.map((action) => renderItem(action, true))}
                </MenuBranch>
              ) : (
                renderItem(item)
              ),
            )}
          </div>
        ))}
    </div>,
    document.body,
  );
}

function WorkspaceGlyph() {
  return (
    <svg
      aria-hidden="true"
      className="workspace-tree__workspace-icon"
      height="18"
      viewBox="0 0 20 20"
      width="18"
    >
      <rect
        x="2.5"
        y="3"
        width="15"
        height="14"
        rx="2.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <path d="M2.5 7h15M8 7v10" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <path
        d="M10.5 10h4M10.5 13h3"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function treeRowStyle(depth: number) {
  // Keep a distinct column even for deeply nested package names.
  const inset = 20 + Math.min(depth, 3) * 13 + Math.max(depth - 3, 0) * 8;
  return { "--tree-indent": `${inset}px` } as CSSProperties;
}

function CreateEntryRow({
  initialName,
  duplicate,
  busy,
  depth,
  kind,
  onCancel,
  onSubmit,
}: {
  readonly initialName?: string;
  readonly duplicate?: boolean;
  readonly busy: boolean;
  readonly depth: number;
  readonly kind: CreatingEntry["kind"];
  readonly onCancel: () => void;
  readonly onSubmit: (fileName: string) => Promise<void>;
}) {
  const { t } = useI18n();
  const [value, setValue] = useState(initialName ?? "");
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const extensionIndex = kind === "file" ? (initialName?.lastIndexOf(".") ?? -1) : -1;
  useEffect(() => {
    const input = inputRef.current;
    input?.focus();
    if (initialName)
      input?.setSelectionRange(0, extensionIndex > 0 ? extensionIndex : initialName.length);
  }, [initialName, extensionIndex]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy || !value.trim()) return;
    let fileName =
      initialName || kind === "folder" ? value.trim() : normalizeWorkspaceFileName(value);
    if (initialName && extensionIndex > 0 && !fileName.includes("."))
      fileName += initialName.slice(extensionIndex);
    if (fileName === initialName && !duplicate) return onCancel();
    if (fileName)
      void onSubmit(fileName).catch((reason: unknown) => {
        if (!initialName) return;
        setError(reason instanceof Error ? reason.message : String(reason));
        requestAnimationFrame(() => inputRef.current?.focus());
      });
  };

  return (
    <>
      <form
        className="workspace-tree__create"
        onContextMenu={(event) => event.stopPropagation()}
        onSubmit={submit}
        data-nested={depth > 0 || undefined}
        style={treeRowStyle(depth)}
      >
        {kind === "folder" ? <FolderIcon /> : <FileGlyph />}
        <input
          aria-invalid={!!error}
          aria-label={t(
            initialName && !duplicate
              ? "workspace.rename"
              : kind === "folder"
                ? "workspace.newFolderName"
                : "workspace.newFileName",
          )}
          disabled={busy}
          onChange={(event) => {
            setValue(event.currentTarget.value);
            setError("");
          }}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            if (event.key === "Escape") {
              event.preventDefault();
              onCancel();
            }
          }}
          placeholder={t(
            kind === "folder"
              ? "workspace.newFolderPlaceholder"
              : "workspace.newFilePlaceholder",
          )}
          ref={inputRef}
          value={value}
        />
        <button
          disabled={busy || !value.trim()}
          type="submit"
          aria-label={t("common.confirm")}
          title={t("common.confirm")}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m5 12 5 5 9-10" />
          </svg>
        </button>
        <button
          disabled={busy}
          onClick={onCancel}
          type="button"
          aria-label={t("common.cancel")}
          title={t("common.cancel")}
        >
          <CloseIcon />
        </button>
      </form>
      {error && (
        <div className="workspace-tree__error" role="alert">
          {error}
        </div>
      )}
    </>
  );
}

const PAGE_SIZE = 24;
const ROW_HEIGHT = 34;
function treeRows(
  nodes: readonly WorkspaceNode[],
  root: string,
  expanded: TreeViewState["expandedDirectories"],
) {
  const rows: {
    node: WorkspaceNode;
    parentPath: string;
    depth: number;
    parent: number;
    ambiguous: ReadonlySet<string>;
  }[] = [];
  function append(
    children: readonly WorkspaceNode[],
    parentPath: string,
    depth: number,
    parent: number,
  ) {
    const ambiguous = ambiguousNoteNames(children.map((node) => node.name));
    for (const node of children) {
      const index = rows.length;
      rows.push({ node, parentPath, depth, parent, ambiguous });
      if (node.kind === "directory" && (expanded[node.path] ?? depth < 1))
        append(node.children ?? [], node.path, depth + 1, index);
    }
  }
  append(nodes, root, 0, -1);
  return rows;
}

function showSidebarRow(row: HTMLElement) {
  const scroller = row.closest<HTMLElement>(".sidebar__body");
  if (!scroller || !scroller.clientHeight) return;
  const area = scroller.getBoundingClientRect(),
    bounds = row.getBoundingClientRect();
  const header = row
    .closest(".workspace-tree-shell")
    ?.querySelector(".workspace-tree__root-header");
  const edge = area.top + scroller.clientTop;
  // The sticky root uses the first line of the sidebar, including when
  // arrowing back up from a deep folder. Only move this scrollport.
  const top = edge + (header && header !== row ? header.getBoundingClientRect().height : 0);
  const bottom = edge + scroller.clientHeight;
  if (bounds.top < top) scroller.scrollTop += bounds.top - top;
  else if (bounds.bottom > bottom) scroller.scrollTop += bounds.bottom - bottom;
}

function TreeNode({
  index,
  ambiguous,
  onBeginRename,
  node,
  activePath,
  onOpen,
  onOpenPermanent,
  onAttachment,
  onAttachmentHint,
  onContextMenu,
  parentPath,
  depth,
  expandedDirectories,
  onToggleDirectory,
  creating,
  createBusy,
  onCancelCreate,
  onCreate,
}: {
  readonly index: number;
  readonly ambiguous: ReadonlySet<string>;
  readonly node: WorkspaceNode;
  readonly activePath?: string;
  readonly onOpen: (path: string) => void;
  readonly onOpenPermanent?: (path: string) => void;
  readonly onAttachment?: (node: WorkspaceNode) => void;
  readonly onAttachmentHint?: (visible: boolean) => void;
  readonly onContextMenu: (event: MouseEvent, target: TreeContextMenu["target"]) => void;
  readonly parentPath: string;
  readonly depth: number;
  readonly expandedDirectories: Readonly<Record<string, boolean>>;
  readonly onToggleDirectory: (path: string, initiallyExpanded: boolean) => void;
  readonly creating: CreatingEntry | null;
  readonly createBusy: boolean;
  readonly onBeginRename?: (node: WorkspaceNode) => void;
  readonly onCancelCreate: () => void;
  readonly onCreate: (directoryPath: string, fileName: string) => Promise<void>;
}) {
  const { t } = useI18n();
  const expanded = expandedDirectories[node.path] ?? depth < 1;

  const renameRow =
    creating && (creating.rename ?? creating.duplicate)?.path === node.path ? (
      <CreateEntryRow
        key={node.path}
        initialName={creating.duplicate ? copyName(node.name) : node.name}
        duplicate={!!creating.duplicate}
        busy={createBusy}
        depth={depth}
        kind={creating.kind}
        onCancel={onCancelCreate}
        onSubmit={(name) => onCreate(node.path, name)}
      />
    ) : null;
  const handleKey = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "F2" && onBeginRename && !createBusy && !isAttachment(node)) {
      event.preventDefault();
      event.stopPropagation();
      onBeginRename(node);
    }
  };
  if (node.kind === "directory") {
    const creatingHere = !creating?.rename && creating?.directoryPath === node.path;
    return (
      <li>
        {renameRow ?? (
          <button
            onKeyDown={handleKey}
            data-tree-index={index}
            aria-expanded={expanded}
            aria-description={node.relativePath}
            className="workspace-tree__row"
            data-root-folder={depth === 0 || undefined}
            onClick={(event) => {
              if (event.button !== 0 || event.ctrlKey) return;
              onToggleDirectory(node.path, depth < 1);
            }}
            onContextMenu={(event) =>
              onContextMenu(event, {
                kind: "node",
                node,
                parentPath,
                expanded,
                toggleExpanded: () => onToggleDirectory(node.path, depth < 1),
              })
            }
            onMouseDown={(event) => {
              if (event.button === 2 || event.ctrlKey) event.preventDefault();
            }}
            style={treeRowStyle(depth)}
            type="button"
          >
            <ArrowRightIcon className="workspace-tree__chevron" />
            {depth === 0 ? (
              <FolderBadge name={node.name} expanded={expanded} />
            ) : (
              <TreeFolder name={node.name} depth={depth} expanded={expanded} />
            )}
            <span>{node.name}</span>
          </button>
        )}
        {creatingHere && (
          <CreateEntryRow
            busy={createBusy}
            depth={depth + 1}
            kind={creating.kind}
            onCancel={onCancelCreate}
            onSubmit={(fileName) => onCreate(node.path, fileName)}
          />
        )}
      </li>
    );
  }

  return (
    <li>
      {renameRow ?? (
        <button
          onKeyDown={handleKey}
          data-tree-index={index}
          aria-label={node.name}
          aria-current={activePath === node.path ? "page" : undefined}
          className={`workspace-tree__row workspace-tree__row--file workspace-tree__row--${node.kind}`}
          onClick={(event) => {
            if (event.button !== 0 || event.ctrlKey) return;
            if (isAttachment(node)) {
              if (node.kind === "office" && event.detail === 1) onAttachmentHint?.(true);
              if (event.detail === 0 || (node.kind === "image" && event.detail === 1))
                onAttachment?.(node);
              return;
            }
            onOpen(node.path);
          }}
          onContextMenu={(event) =>
            onContextMenu(event, { kind: "node", node, parentPath })
          }
          onDoubleClick={(event) => {
            if (event.button !== 0 || event.ctrlKey) return;
            event.preventDefault();
            if (isAttachment(node)) {
              if (node.kind === "office") onAttachmentHint?.(false);
              if (node.kind !== "image") onAttachment?.(node);
            } else onOpenPermanent?.(node.path);
          }}
          onMouseDown={(event) => {
            if (event.button === 2 || event.ctrlKey) event.preventDefault();
          }}
          style={treeRowStyle(depth)}
          aria-description={
            node.kind === "office"
              ? node.relativePath + " · " + t("workspace.doubleClickSystem")
              : node.kind === "other"
                ? node.relativePath + " · " + t(revealLocationKey())
                : node.relativePath
          }
          type="button"
        >
          <FileGlyph node={node} />
          <span>
            <NoteName name={node.name} ambiguous={ambiguous} keepTail />
          </span>
        </button>
      )}
    </li>
  );
}

function MoveDestination({
  node,
  choices,
  zh,
  choose,
  close,
}: {
  node: WorkspaceNode;
  choices: { path: string; name: string }[];
  zh: boolean;
  choose: (path: string) => void;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState(choices[0]?.path ?? "");
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal?.();
    return () => dialog.close?.();
  }, []);
  const title = zh ? "移动到" : "Move to";
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={close}
      className="workspace-move"
      onKeyDown={(event) => event.stopPropagation()}
    >
      <strong>{title}</strong>
      <p>{node.relativePath}</p>
      {choices.length ? (
        <ChoiceMenu
          label={zh ? "目标目录" : "Destination folder"}
          value={selected}
          onChange={setSelected}
          options={choices.map((c) => ({ value: c.path, label: c.name }))}
        />
      ) : (
        <p>{zh ? "当前工作区没有其他可用目录" : "No other folders in this workspace"}</p>
      )}
      <footer>
        <button type="button" className="settings-reset-button" onClick={close}>
          {zh ? "取消" : "Cancel"}
        </button>
        <button
          type="button"
          className="primary-button"
          disabled={!selected}
          onClick={() => selected && choose(selected)}
        >
          {zh ? "预览移动" : "Preview move"}
        </button>
      </footer>
    </dialog>
  );
}

function copyName(name: string) {
  const dot = name.lastIndexOf(".");
  return dot < 0 ? name + " copy" : name.slice(0, dot) + " copy" + name.slice(dot);
}

export function WorkspaceTree({
  views,
  nodes,
  rootPath,
  rootName,
  appearance,
  onStyle,
  rootParent,
  rootActive = false,
  showHidden = false,
  mode = "editable",
  onModeChange,
  onAttachment,
  onAttachmentHint,
  activePath,
  onOpen,
  onOpenPermanent,
  onOpenInNewTab,
  favoritePaths = [],
  onFavoriteFolder,
  onToggleFavorite,
  onActivateWorkspace,
  onCloseWorkspace,
  onShowHiddenChange,
  onImageSettings,
  onCleanupImages,
  onCopyPath,
  onCreateFile,
  onCreateFolder,
  onQuickOpen,
  onRename,
  onDuplicate,
  onMoveFile,
  nestedRoots,
  onDeleteRequested,
  onReveal,
  actionLabels,
  ariaLabel,
  contextMenuRequest,
  onContextMenuRequestHandled,
}: WorkspaceTreeProps) {
  const { locale, t } = useI18n();
  const resolvedAriaLabel = ariaLabel ?? t("workspace.tree");
  const [contextMenu, setContextMenu] = useState<TreeContextMenu | null>(null);
  const [creating, setCreating] = useState<CreatingEntry | null>(null);
  const [createBusy, setCreateBusy] = useState(false);
  const [moving, setMoving] = useState<{
    node: WorkspaceNode;
    choices: { path: string; name: string }[];
  }>();
  const [view, setView] = useState<TreeViewState>(
    () =>
      views?.get(rootPath) ?? {
        rootExpanded: true,
        expandedDirectories: {},
        activeLocated: false,
        revealRevision: 0,
      },
  );
  const treeRef = useRef<HTMLDivElement>(null);
  const visibleNodes = useMemo(
    () =>
      visibleTreeNodes(
        nodes,
        showHidden,
        view.sort,
        new Intl.Collator(locale, { numeric: true }),
        mode,
      ),
    [nodes, showHidden, view.sort, locale, mode],
  );
  const ancestors = useMemo(
    () => activeFileAncestors(visibleNodes, activePath),
    [visibleNodes, activePath],
  );
  const [lastContextMenuRequestId, setLastContextMenuRequestId] = useState<number>();
  const acknowledgedRequestId = useRef<number | undefined>(undefined);

  // A navigation (or the first arrival of its file tree) reveals the active
  // document once. Later tree refreshes must not undo the user's manual folds.
  if (view.activePath !== activePath || view.activeLocated !== (ancestors !== null)) {
    setView({
      ...view,
      activePath,
      activeLocated: ancestors !== null,
      ...(ancestors !== null
        ? {
            rootExpanded: true,
            expandedDirectories: {
              ...view.expandedDirectories,
              ...Object.fromEntries(ancestors.map((path) => [path, true])),
            },
            revealRevision: view.revealRevision + 1,
          }
        : {}),
    });
  }

  const [filter, setFilter] = useState<string | null>(null);
  const [folds, setFolds] = useState<Record<string, boolean>>({});
  const filterField = useRef<HTMLInputElement>(null);
  const filterLabel = locale === "zh-CN" ? "筛选文件树" : "Filter file tree";
  const startFilter = () => {
    setView((current) => ({ ...current, rootExpanded: true }));
    setFilter((current) => current ?? "");
    filterField.current?.focus({ preventScroll: true });
  };
  const filtering = filter !== null;
  useLayoutEffect(() => {
    if (filtering && view.rootExpanded && filterField.current) {
      filterField.current.focus({ preventScroll: true });
      showSidebarRow(filterField.current);
    }
  }, [filtering, view.rootExpanded]);
  const query = filter?.trim().toLocaleLowerCase();
  const filtered = useMemo(
    () => (query ? filteredTree(visibleNodes, query, folds) : null),
    [visibleNodes, query, folds],
  );
  const expanded = filtered?.expanded ?? view.expandedDirectories;
  const rows = useMemo(
    () => treeRows(filtered?.nodes ?? visibleNodes, rootPath, expanded),
    [visibleNodes, filtered, rootPath, expanded],
  );
  const list = useRef<HTMLUListElement>(null);
  const activeIndex = useMemo(
    () => (activePath ? rows.findIndex((r) => r.node.path === activePath) : -1),
    [rows, activePath],
  );
  const editingIndex = creating
    ? rows.findIndex((r) => r.node.path === creating.directoryPath)
    : -1;
  const [focused, setFocused] = useState(-1);
  const pendingFocus = useRef(-1);
  const [range, setRange] = useState({ start: 0, end: 2 });
  const windowed = rows.length > PAGE_SIZE * 4;
  const revealed = useRef(views?.get(rootPath)?.revealRevision ?? 0);
  useLayoutEffect(() => {
    views?.set(rootPath, view);
  }, [views, rootPath, view]);
  useLayoutEffect(() => {
    if (revealed.current === view.revealRevision) return;
    revealed.current = view.revealRevision;
    const row = treeRef.current?.querySelector<HTMLElement>('[aria-current="page"]');
    if (row) showSidebarRow(row);
  }, [view.revealRevision]);
  useLayoutEffect(() => {
    const ul = list.current,
      box = ul?.closest<HTMLElement>(".sidebar__body");
    if (!windowed || !ul || !box) return;
    const update = () => {
      const y = box.getBoundingClientRect().top - ul.getBoundingClientRect().top;
      const start = Math.floor(y / (ROW_HEIGHT * PAGE_SIZE)) - 1;
      const end = Math.floor((y + box.clientHeight) / (ROW_HEIGHT * PAGE_SIZE)) + 1;
      setRange((old) => (old.start === start && old.end === end ? old : { start, end }));
    };
    update();
    const resize =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    resize?.observe(box);
    if (box.firstElementChild) resize?.observe(box.firstElementChild);
    const roots = ul.closest(".workspace-roots");
    if (roots) resize?.observe(roots);
    box.addEventListener("scroll", update, { passive: true });
    return () => {
      resize?.disconnect();
      box.removeEventListener("scroll", update);
    };
  }, [windowed, rows, view.rootExpanded]);
  const focusRow = (index: number) => {
    const button = treeRef.current?.querySelector<HTMLButtonElement>(
      index < 0 ? ".workspace-tree__root-header" : `[data-tree-index="${index}"]`,
    );
    if (!button) return false;
    button.focus({ preventScroll: true });
    showSidebarRow(button);
    return true;
  };
  useLayoutEffect(() => {
    if (pendingFocus.current >= 0) {
      focusRow(pendingFocus.current);
      pendingFocus.current = -1;
    }
  }, [focused]);
  const move = (event: ReactKeyboardEvent) => {
    if (
      !(event.target instanceof HTMLButtonElement) ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.nativeEvent.isComposing ||
      event.keyCode === 229
    )
      return;
    const button = event.target;
    if (!button.matches(".workspace-tree__root-header,[data-tree-index]")) return;
    if (event.key === "/" && !creating) {
      event.preventDefault();
      event.stopPropagation();
      startFilter();
      return;
    }
    const index = Number(button.dataset.treeIndex ?? -1),
      row = rows[index];
    const first = rootName ? -1 : 0;
    const last = rootName && !view.rootExpanded ? -1 : rows.length - 1;
    let next = index;
    switch (event.key) {
      case "ArrowUp":
        next = Math.max(first, index - 1);
        break;
      case "ArrowDown":
        next = Math.min(last, index + 1);
        break;
      case "Home":
        next = first;
        break;
      case "End":
        next = last;
        break;
      case "ArrowLeft":
        if (button.getAttribute("aria-expanded") === "true") button.click();
        else next = row?.parent ?? index;
        break;
      case "ArrowRight":
        if (button.getAttribute("aria-expanded") === "false") button.click();
        else if (rows[index + 1]?.parent === index) next = index + 1;
        break;
      case "Enter":
        if (!event.repeat) button.click();
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (next !== index && next >= first && next <= last && !focusRow(next)) {
      pendingFocus.current = next;
      setFocused(next);
    }
  };
  const toggleRoot = () =>
    setView((current) => ({ ...current, rootExpanded: !current.rootExpanded }));
  const toggleDirectory = (path: string, initiallyExpanded: boolean) =>
    filtered
      ? setFolds((old) => ({ ...old, [path]: !expanded[path] }))
      : setView((current) => ({
          ...current,
          expandedDirectories: {
            ...current.expandedDirectories,
            [path]: !(current.expandedDirectories[path] ?? initiallyExpanded),
          },
        }));
  const { rootExpanded } = view;

  if (contextMenuRequest && contextMenuRequest.id !== lastContextMenuRequestId) {
    setLastContextMenuRequestId(contextMenuRequest.id);
    setContextMenu({
      target: { kind: "root" },
      x: contextMenuRequest.x,
      y: contextMenuRequest.y,
    });
  }

  useEffect(() => {
    if (
      !contextMenuRequest ||
      !onContextMenuRequestHandled ||
      contextMenuRequest.id !== lastContextMenuRequestId ||
      acknowledgedRequestId.current === contextMenuRequest.id
    )
      return;
    acknowledgedRequestId.current = contextMenuRequest.id;
    onContextMenuRequestHandled(contextMenuRequest.id);
  }, [contextMenuRequest, lastContextMenuRequestId, onContextMenuRequestHandled]);

  const openContextMenu = (
    event: MouseEvent,
    target: TreeContextMenu["target"] = { kind: "root" },
  ) => {
    event.preventDefault();
    event.stopPropagation();
    const keyboard = event.clientX === 0 && event.clientY === 0;
    const trigger = event.currentTarget as HTMLElement;
    const bounds = trigger.getBoundingClientRect();
    setContextMenu({
      target,
      x: keyboard ? bounds.left + 20 : event.clientX,
      y: keyboard ? bounds.bottom : event.clientY,
      trigger,
      keyboard,
    });
  };

  const create = async (directoryPath: string, fileName: string) => {
    if (creating?.duplicate) {
      if (!onDuplicate || createBusy) return;
      setCreateBusy(true);
      try {
        await onDuplicate(creating.duplicate, fileName);
        setCreating(null);
      } finally {
        setCreateBusy(false);
      }
      return;
    }
    if (creating?.rename) {
      if (!onRename || createBusy) return;
      setCreateBusy(true);
      try {
        const nextPath = await onRename(creating.rename, fileName);
        setView((current) => ({
          ...current,
          expandedDirectories: Object.fromEntries(
            Object.entries(current.expandedDirectories).map(([path, expanded]) => [
              pathAfterRename(path, directoryPath, nextPath),
              expanded,
            ]),
          ),
        }));
        setCreating(null);
      } finally {
        setCreateBusy(false);
      }
      return;
    }
    const action = creating?.kind === "folder" ? onCreateFolder : onCreateFile;
    if (!action) return;
    setCreateBusy(true);
    try {
      await action(directoryPath, fileName);
      setCreating(null);
    } finally {
      setCreateBusy(false);
    }
  };

  const menuTarget = contextMenu?.target.kind === "node" ? contextMenu.target : undefined;
  const menuNode = menuTarget?.node;
  const menuPath = menuNode?.path ?? rootPath;
  const menuDirectory =
    menuNode?.kind === "directory" ? menuNode.path : (menuTarget?.parentPath ?? rootPath);
  const rootLabel = rootParent ? rootName + " · " + rootParent : rootName;
  const rootToggleLabel = rootExpanded
    ? (actionLabels?.collapseWorkspace ?? t("workspace.collapse"))
    : (actionLabels?.expandWorkspace ?? t("workspace.expand"));
  const beginCreate = (kind: CreatingEntry["kind"]) => {
    setCreating({ directoryPath: menuDirectory, kind });
    setView((current) => ({ ...current, rootExpanded: true }));
    if (menuTarget?.node.kind === "directory" && !menuTarget.expanded) {
      menuTarget.toggleExpanded?.();
    }
  };
  const attachment = menuNode && isAttachment(menuNode);
  const openActions: TreeMenuItem[] = attachment
    ? menuNode.kind !== "other" && onAttachment
      ? [
          {
            label: t(
              menuNode.kind === "image" ? "workspace.previewImage" : "workspace.openSystem",
            ),
            action: () => onAttachment(menuNode),
          },
        ]
      : []
    : menuNode && menuNode.kind !== "directory"
      ? [
          { label: t("workspace.open"), action: () => onOpen(menuPath) },
          ...(onOpenInNewTab
            ? [{ label: t("workspace.openNewTab"), action: () => onOpenInNewTab(menuPath) }]
            : []),
          ...(onToggleFavorite
            ? [
                {
                  label: isFavorite(favoritePaths, menuPath)
                    ? favoriteLabels[locale].remove
                    : favoriteLabels[locale].addFile,
                  action: () => onToggleFavorite(menuPath),
                },
              ]
            : []),
        ]
      : [];
  const createActions: TreeMenuItem[] = [
    ...(onCreateFile
      ? [
          {
            icon: <PlusIcon />,
            label: t("workspace.newFile"),
            action: () => beginCreate("file"),
          },
        ]
      : []),
    ...(onCreateFolder
      ? [
          {
            icon: <MenuIcon name="workspace" />,
            label: t("workspace.newFolder"),
            action: () => beginCreate("folder"),
          },
        ]
      : []),
  ];
  const navigationActions: TreeMenuItem[] = [
    ...(onFavoriteFolder && menuNode?.kind === "directory"
      ? [
          {
            label:
              locale === "zh-CN" ? "收藏本层 Markdown" : "Favorite Markdown in this folder",
            action: () =>
              onFavoriteFolder(
                (menuNode.children ?? [])
                  .filter((n) => n.kind === "markdown")
                  .map((n) => n.path),
              ),
          },
        ]
      : []),
    ...(!menuNode && rootName
      ? [
          {
            icon: <MenuIcon name="filter" />,
            shortcut: "/",
            label: filterLabel,
            action: startFilter,
          },
          ...(ancestors
            ? [
                {
                  icon: <MenuIcon name="focus" />,
                  label: locale === "zh-CN" ? "定位当前文件" : "Locate current file",
                  action: () => {
                    setFilter(null);
                    setView((current) => ({
                      ...current,
                      rootExpanded: true,
                      expandedDirectories: {
                        ...current.expandedDirectories,
                        ...Object.fromEntries(ancestors.map((path) => [path, true])),
                      },
                      revealRevision: current.revealRevision + 1,
                    }));
                  },
                },
              ]
            : []),
        ]
      : []),
    ...(onQuickOpen
      ? [
          {
            icon: <MenuIcon name="quick" />,
            label: t("workspace.findFile"),
            action: () => onQuickOpen(menuDirectory),
          },
        ]
      : []),
  ];
  const viewActions: TreeMenuItem[] = [
    ...(!menuNode && rootName && onModeChange
      ? (["markdown", "editable", "all"] as const).map((value) => ({
          label: t(`workspace.tree.${value}`),
          checked: mode === value,
          radio: true,
          action: () => onModeChange(rootPath, value),
        }))
      : []),
    ...(!menuNode && rootName
      ? [
          {
            separator: !!onModeChange,
            label: locale === "zh-CN" ? "按名称排序" : "Sort by name",
            checked: view.sort !== "modified",
            action: () => setView((current) => ({ ...current, sort: "name" })),
          },
          {
            label: locale === "zh-CN" ? "最近修改优先" : "Recently modified first",
            checked: view.sort === "modified",
            action: () => setView((current) => ({ ...current, sort: "modified" })),
          },
          {
            separator: true,
            label: locale === "zh-CN" ? "折叠所有目录" : "Collapse all folders",
            action: () =>
              filtered
                ? setFolds(
                    Object.fromEntries(
                      visibleNodes
                        .filter((n) => n.kind === "directory")
                        .map((n) => [n.path, false]),
                    ),
                  )
                : setView((current) => ({
                    ...current,
                    expandedDirectories: Object.fromEntries(
                      visibleNodes
                        .filter((n) => n.kind === "directory")
                        .map((n) => [n.path, false]),
                    ),
                  })),
          },
        ]
      : []),
    ...(!menuNode && rootName ? [{ label: rootToggleLabel, action: toggleRoot }] : []),
    ...(!menuNode && onShowHiddenChange
      ? [
          {
            label: t("workspace.showHiddenFiles"),
            checked: showHidden,
            action: () => onShowHiddenChange(rootPath, !showHidden),
          },
        ]
      : []),
    ...(menuTarget?.toggleExpanded
      ? [
          {
            label: t(
              menuTarget.expanded ? "workspace.collapseFolder" : "workspace.expandFolder",
            ),
            action: menuTarget.toggleExpanded,
          },
        ]
      : []),
  ];
  const appearanceActions: TreeMenuItem[] = [
    ...(!menuNode && onStyle
      ? [
          {
            icon: <MenuIcon name="palette" />,
            label: locale === "zh-CN" ? "图标与颜色…" : "Icon and color…",
            action: onStyle,
          },
        ]
      : []),
  ];
  const imageActions: TreeMenuItem[] = [
    ...(!menuNode && onImageSettings
      ? [
          {
            icon: <MenuIcon name="images" />,
            label: t("workspace.imageSettings"),
            action: () => onImageSettings(rootPath),
          },
        ]
      : []),
    ...(!menuNode && onCleanupImages
      ? [
          {
            icon: <MenuIcon name="cleanup" />,
            label: locale === "zh-CN" ? "清理未引用图片…" : "Unused images…",
            action: () => onCleanupImages(rootPath),
          },
        ]
      : []),
  ];
  const beginRename =
    onRename && !createBusy
      ? (node: WorkspaceNode) =>
          setCreating({
            directoryPath: node.path,
            kind: node.kind === "directory" ? "folder" : "file",
            rename: node,
          })
      : undefined;
  const locationActions: TreeMenuItem[] = [
    ...(menuNode?.kind === "markdown" && onMoveFile && !createBusy
      ? [
          {
            label: locale === "zh-CN" ? "移动到…" : "Move to…",
            action: () => {
              const choices = [{ path: rootPath, name: rootLabel ?? rootPath }];
              function visit(nodes: readonly WorkspaceNode[]) {
                for (const n of nodes)
                  if (n.kind === "directory" && !nestedRoots?.includes(n.path)) {
                    choices.push({ path: n.path, name: n.relativePath });
                    visit(n.children ?? []);
                  }
              }
              visit(visibleNodes);
              setMoving({
                node: menuNode,
                choices: choices.filter((c) => c.path !== menuDirectory),
              });
            },
          },
        ]
      : []),
    ...(menuNode &&
    !attachment &&
    menuNode.kind !== "directory" &&
    onDuplicate &&
    !createBusy
      ? [
          {
            label: locale === "zh-CN" ? "创建副本…" : "Duplicate…",
            action: () =>
              setCreating({
                directoryPath: menuNode.path,
                kind: "file",
                duplicate: menuNode,
              }),
          },
        ]
      : []),
    ...(menuNode && !attachment && beginRename
      ? [{ label: t("workspace.rename"), action: () => beginRename(menuNode) }]
      : []),
    ...(menuNode && onCopyPath
      ? [
          {
            label: t("workspace.copyRelativePath"),
            action: () => onCopyPath(menuNode.relativePath),
          },
        ]
      : []),
    ...(onCopyPath
      ? [
          {
            icon: <MenuIcon name="copy" />,
            label: actionLabels?.copyPath ?? t("workspace.copyPath"),
            action: () => onCopyPath(menuPath),
          },
        ]
      : []),
    ...(onReveal
      ? [
          {
            icon: <MenuIcon name="folder" />,
            label: t(revealLocationKey()),
            action: () => onReveal(menuPath),
          },
        ]
      : []),
  ];
  const closeActions: TreeMenuItem[] = menuNode
    ? onDeleteRequested && !attachment
      ? [
          {
            label: actionLabels?.deleteItem ?? t("workspace.delete"),
            action: () => onDeleteRequested(menuNode),
            danger: true,
          },
        ]
      : []
    : onCloseWorkspace
      ? [
          {
            icon: <CloseIcon />,
            label: actionLabels?.closeWorkspace ?? t("workspace.close"),
            action: () => onCloseWorkspace(rootPath),
          },
        ]
      : [];

  return (
    <div
      className="workspace-tree-shell"
      onKeyDown={move}
      onFocus={(event) => {
        if (event.target instanceof HTMLElement && event.target.dataset.treeIndex)
          setFocused(Number(event.target.dataset.treeIndex));
      }}
      onBlur={(event) => {
        if (
          !(event.relatedTarget instanceof Node) ||
          !event.currentTarget.contains(event.relatedTarget)
        )
          setFocused(-1);
      }}
      onContextMenu={(event) => openContextMenu(event)}
      ref={treeRef}
    >
      {rootName && (
        <button
          aria-current={rootActive ? "true" : undefined}
          aria-expanded={rootExpanded}
          aria-label={`${rootToggleLabel} · ${rootLabel}`}
          className="workspace-tree__root-header"
          onClick={(event) => {
            if (event.button !== 0 || event.ctrlKey) return;
            onActivateWorkspace?.(rootPath);
            toggleRoot();
          }}
          onContextMenu={(event) => openContextMenu(event)}
          onMouseDown={(event) => {
            if (event.button === 2 || event.ctrlKey) event.preventDefault();
          }}
          aria-description={rootPath}
          type="button"
        >
          {appearance ? (
            <WorkspaceBadge
              className="workspace-tree__workspace-icon"
              appearance={appearance}
              fallback={appearance.mark}
            />
          ) : (
            <WorkspaceGlyph />
          )}
          <span
            className="workspace-tree__root-title"
            data-identified={rootParent ? true : undefined}
          >
            <span className="workspace-tree__root-kind">
              {activePath && !rootActive && (nestedRoots?.length ?? 0) > 1
                ? locale === "zh-CN"
                  ? "本文所属"
                  : "File here"
                : rootActive && (nestedRoots?.length ?? 0) > 1
                  ? locale === "zh-CN"
                    ? rootParent
                      ? "当前"
                      : "当前工作区"
                    : "Active"
                  : t("workspace.label")}
            </span>
            <span className="workspace-tree__root-name">{rootName}</span>
            {rootParent && (
              <span dir="auto" className="workspace-tree__root-parent">
                {rootParent}
              </span>
            )}
          </span>
          <svg
            aria-hidden="true"
            className="workspace-tree__root-collapse"
            height="14"
            viewBox="0 0 16 16"
            width="14"
          >
            <path
              d="m4.5 6 3.5 3.5L11.5 6"
              fill="none"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="1.4"
            />
          </svg>
        </button>
      )}
      {(!rootName || rootExpanded) && (
        <>
          {filter !== null && (
            <div className="tree-filter">
              <div className="search-field">
                <SearchIcon width={16} height={16} />
                <input
                  ref={filterField}
                  aria-label={filterLabel}
                  placeholder={filterLabel}
                  value={filter}
                  onContextMenu={(event) => event.stopPropagation()}
                  onChange={(event) => {
                    setFilter(event.target.value);
                    setFolds({});
                  }}
                  onKeyDown={(event) => {
                    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                    if (event.key === "Escape") {
                      event.preventDefault();
                      event.stopPropagation();
                      setFilter(null);
                      focusRow(-1);
                    } else if (event.key === "ArrowDown" || event.key === "Enter") {
                      event.preventDefault();
                      event.stopPropagation();
                      if (event.key === "ArrowDown") focusRow(0);
                      else {
                        const first = rows.find((row) => row.node.kind !== "directory");
                        if (first) {
                          if (isAttachment(first.node)) onAttachment?.(first.node);
                          else onOpen(first.node.path);
                        }
                      }
                    }
                  }}
                />
                <button
                  type="button"
                  aria-label={locale === "zh-CN" ? "关闭筛选" : "Close filter"}
                  onClick={() => {
                    setFilter(null);
                    focusRow(-1);
                  }}
                >
                  <CloseIcon width={15} height={15} />
                </button>
              </div>
              {query && !rows.length && (
                <span role="status">
                  {locale === "zh-CN" ? "无匹配文件" : "No matching files"}
                </span>
              )}
            </div>
          )}
          {creating?.directoryPath === rootPath && (
            <CreateEntryRow
              busy={createBusy}
              depth={0}
              kind={creating.kind}
              onCancel={() => setCreating(null)}
              onSubmit={(fileName) => create(rootPath, fileName)}
            />
          )}
          <ul ref={list} className="workspace-tree" aria-label={resolvedAriaLabel}>
            {Array.from({ length: Math.ceil(rows.length / PAGE_SIZE) }, (_, page) => {
              const start = page * PAGE_SIZE;
              const mounted =
                !windowed ||
                (page >= range.start && page <= range.end) ||
                (focused >= 0 && Math.abs(Math.floor(focused / PAGE_SIZE) - page) <= 1) ||
                Math.floor(activeIndex / PAGE_SIZE) === page ||
                Math.floor(editingIndex / PAGE_SIZE) === page;
              if (!mounted)
                return (
                  <li
                    key={"page-" + page}
                    aria-hidden="true"
                    style={{
                      height: Math.min(PAGE_SIZE, rows.length - start) * ROW_HEIGHT,
                    }}
                  />
                );
              return rows
                .slice(start, start + PAGE_SIZE)
                .map(({ node, depth, parentPath, ambiguous }, offset) => (
                  <TreeNode
                    ambiguous={ambiguous}
                    activePath={activePath}
                    createBusy={createBusy}
                    creating={creating}
                    depth={depth}
                    index={start + offset}
                    expandedDirectories={expanded}
                    key={node.path}
                    node={node}
                    onBeginRename={beginRename}
                    onCancelCreate={() => setCreating(null)}
                    onContextMenu={openContextMenu}
                    onCreate={create}
                    onOpen={onOpen}
                    onAttachment={onAttachment}
                    onAttachmentHint={onAttachmentHint}
                    onOpenPermanent={onOpenPermanent}
                    onToggleDirectory={toggleDirectory}
                    parentPath={parentPath}
                  />
                ));
            })}
          </ul>
        </>
      )}
      {moving &&
        onMoveFile &&
        createPortal(
          <MoveDestination
            node={moving.node}
            choices={moving.choices}
            zh={locale === "zh-CN"}
            close={() => setMoving(undefined)}
            choose={(directory) => {
              setMoving(undefined);
              void onMoveFile(moving.node, directory);
            }}
          />,
          document.body,
        )}
      {contextMenu && (
        <WorkspaceContextMenu
          groups={[
            openActions,
            createActions,
            navigationActions,
            !menuNode && viewActions.length > 1
              ? [
                  {
                    label: locale === "zh-CN" ? "排序与显示" : "Sort & view",
                    detail: onModeChange ? t(`workspace.tree.${mode}`) : undefined,
                    items: viewActions,
                  },
                  ...appearanceActions,
                ]
              : [...viewActions, ...appearanceActions],
            imageActions,
            locationActions,
            closeActions,
          ]}
          appearance={appearance}
          rootActions={!menuNode}
          targetName={!menuNode && (nestedRoots?.length ?? 0) > 1 ? rootLabel : undefined}
          menu={contextMenu}
          onClose={() => setContextMenu(null)}
        />
      )}
    </div>
  );
}
