import { NOTEBOOK_MARKS, type NotebookMark } from "../../app/settings/model";

export const workspaceColors = {
  blue: "#3568cc",
  teal: "#117d72",
  moss: "#538139",
  amber: "#b96921",
  red: "#c14945",
  rose: "#b04579",
  plum: "#7452bb",
  slate: "#516176",
};
export type WorkspaceColor = keyof typeof workspaceColors;
export interface WorkspaceAppearance {
  mark: NotebookMark;
  color: WorkspaceColor;
}

// Keep the user's notebook symbol and a stable cover when roots are
// reordered, closed or filtered. Explicit choices always take precedence.
const covers = ["teal", "blue", "plum", "amber", "moss", "rose", "slate"] as const;
export function defaultCover(path: string, mark: NotebookMark): WorkspaceAppearance {
  let code = 0;
  for (const ch of path) code = (code * 31 + ch.codePointAt(0)!) >>> 0;
  return { mark, color: covers[code % covers.length]! };
}

export const WORKSPACE_HISTORY_STORAGE_KEY = "markdown-workspace.workspaces.v1";

const MAX_RECENT_ITEMS = 12;
const MAX_IMAGE_DIRECTORY_LENGTH = 4096;

export type TreeMode = "markdown" | "editable" | "all";

export interface RememberedWorkspace {
  readonly path: string;
  readonly name: string;
  readonly lastOpenedAt: number;
  readonly showHidden?: boolean;
  readonly treeMode?: TreeMode;
  readonly appearance?: WorkspaceAppearance;
  readonly imageDirectoryPath?: string | null;
}

export interface RememberedFile {
  readonly path: string;
  readonly name: string;
  readonly lastOpenedAt: number;
}

export interface WorkspaceHistoryState {
  readonly openWorkspaces: readonly RememberedWorkspace[];
  readonly recentWorkspaces: readonly RememberedWorkspace[];
  readonly recentFiles: readonly RememberedFile[];
  readonly activeWorkspacePath: string | null;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const emptyWorkspaceHistory: WorkspaceHistoryState = Object.freeze({
  openWorkspaces: Object.freeze([]),
  recentWorkspaces: Object.freeze([]),
  recentFiles: Object.freeze([]),
  activeWorkspacePath: null,
});

function currentStorage(): StorageLike | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function validWorkspace(value: unknown): value is RememberedWorkspace {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<RememberedWorkspace>;
  return (
    typeof item.path === "string" &&
    item.path.length > 0 &&
    typeof item.name === "string" &&
    item.name.length > 0 &&
    typeof item.lastOpenedAt === "number" &&
    Number.isFinite(item.lastOpenedAt)
  );
}

function validFile(value: unknown): value is RememberedFile {
  return validWorkspace(value);
}

function normalizeWorkspace(workspace: RememberedWorkspace): RememberedWorkspace {
  const { path, name, lastOpenedAt, showHidden, treeMode, imageDirectoryPath } = workspace;
  return {
    path,
    name,
    lastOpenedAt,
    ...(workspace.appearance &&
    NOTEBOOK_MARKS.includes(workspace.appearance.mark) &&
    typeof workspace.appearance.color === "string" &&
    Object.hasOwn(workspaceColors, workspace.appearance.color)
      ? {
          appearance: {
            mark: workspace.appearance.mark,
            color: workspace.appearance.color,
          },
        }
      : {}),
    ...(typeof showHidden === "boolean" ? { showHidden } : {}),
    ...(treeMode === "markdown" || treeMode === "all" ? { treeMode } : {}),
    ...(imageDirectoryPath !== undefined
      ? { imageDirectoryPath: normalizeWorkspaceImageDirectoryPath(imageDirectoryPath) }
      : {}),
  };
}

export function normalizeWorkspaceImageDirectoryPath(value: unknown): string | null {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > MAX_IMAGE_DIRECTORY_LENGTH ||
    Array.from(value).some((character) => {
      const code = character.charCodeAt(0);
      return code < 32 || code === 127;
    })
  ) {
    return null;
  }
  // Paths come from the native directory picker. Preserve spaces and Unicode;
  // only concrete absolute paths may become a workspace destination.
  const isAbsolute =
    value.startsWith("/") ||
    /^[a-z]:[\\/]/iu.test(value) ||
    /^\\\\[^\\/]+[\\/][^\\/]+/u.test(value);
  return isAbsolute ? value : null;
}

function normalizeFile({ path, name, lastOpenedAt }: RememberedFile): RememberedFile {
  return { path, name, lastOpenedAt };
}

function uniqueByPath<T extends { readonly path: string }>(items: readonly T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (seen.has(item.path)) return false;
    seen.add(item.path);
    return true;
  });
}

export function loadWorkspaceHistory(
  storage: StorageLike | null = currentStorage(),
): WorkspaceHistoryState {
  if (!storage) return emptyWorkspaceHistory;

  try {
    const serialized = storage.getItem(WORKSPACE_HISTORY_STORAGE_KEY);
    if (!serialized) return emptyWorkspaceHistory;
    const parsed = JSON.parse(serialized) as Partial<WorkspaceHistoryState>;
    const openWorkspaces = uniqueByPath(
      (Array.isArray(parsed.openWorkspaces) ? parsed.openWorkspaces : [])
        .filter(validWorkspace)
        .map(normalizeWorkspace),
    );
    const recentWorkspaces = uniqueByPath(
      (Array.isArray(parsed.recentWorkspaces) ? parsed.recentWorkspaces : [])
        .filter(validWorkspace)
        .map(normalizeWorkspace)
        .sort((left, right) => right.lastOpenedAt - left.lastOpenedAt)
        .slice(0, MAX_RECENT_ITEMS),
    );
    const recentFiles = uniqueByPath(
      (Array.isArray(parsed.recentFiles) ? parsed.recentFiles : [])
        .filter(validFile)
        .map(normalizeFile)
        .sort((left, right) => right.lastOpenedAt - left.lastOpenedAt)
        .slice(0, MAX_RECENT_ITEMS),
    );
    const activeWorkspacePath =
      typeof parsed.activeWorkspacePath === "string" &&
      openWorkspaces.some((workspace) => workspace.path === parsed.activeWorkspacePath)
        ? parsed.activeWorkspacePath
        : (openWorkspaces[0]?.path ?? null);

    return { openWorkspaces, recentWorkspaces, recentFiles, activeWorkspacePath };
  } catch {
    return emptyWorkspaceHistory;
  }
}

export function saveWorkspaceHistory(
  state: WorkspaceHistoryState,
  storage: StorageLike | null = currentStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(
      WORKSPACE_HISTORY_STORAGE_KEY,
      JSON.stringify({
        openWorkspaces: state.openWorkspaces.map(normalizeWorkspace),
        recentWorkspaces: state.recentWorkspaces.map(normalizeWorkspace),
        recentFiles: state.recentFiles.map(normalizeFile),
        activeWorkspacePath: state.activeWorkspacePath,
      }),
    );
  } catch {
    // Preferences are a convenience; editing must continue if storage is unavailable.
  }
}

export function rememberWorkspace(
  state: WorkspaceHistoryState,
  workspace: {
    readonly path: string;
    readonly name: string;
    readonly showHidden?: boolean;
    readonly imageDirectoryPath?: string | null;
  },
  now = Date.now(),
): WorkspaceHistoryState {
  const previous = [...state.openWorkspaces, ...state.recentWorkspaces].find(
    (item) => item.path === workspace.path,
  );
  const showHidden = workspace.showHidden ?? previous?.showHidden;
  const imageDirectoryPath =
    workspace.imageDirectoryPath === undefined
      ? previous?.imageDirectoryPath
      : workspace.imageDirectoryPath;
  const remembered = normalizeWorkspace({
    treeMode: previous?.treeMode,
    appearance: previous?.appearance,
    ...workspace,
    ...(showHidden !== undefined ? { showHidden } : {}),
    ...(imageDirectoryPath !== undefined ? { imageDirectoryPath } : {}),
    lastOpenedAt: now,
  });
  return {
    ...state,
    openWorkspaces: [
      ...state.openWorkspaces.filter((item) => item.path !== workspace.path),
      remembered,
    ],
    recentWorkspaces: [
      remembered,
      ...state.recentWorkspaces.filter((item) => item.path !== workspace.path),
    ].slice(0, MAX_RECENT_ITEMS),
    activeWorkspacePath: workspace.path,
  };
}

export function setWorkspaceAppearance(
  state: WorkspaceHistoryState,
  path: string,
  appearance?: WorkspaceAppearance,
): WorkspaceHistoryState {
  const update = (item: RememberedWorkspace) =>
    item.path === path ? normalizeWorkspace({ ...item, appearance }) : item;
  return {
    ...state,
    openWorkspaces: state.openWorkspaces.map(update),
    recentWorkspaces: state.recentWorkspaces.map(update),
  };
}

export function getWorkspaceTreeMode(state: WorkspaceHistoryState, path: string): TreeMode {
  return (
    (
      state.openWorkspaces.find((item) => item.path === path) ??
      state.recentWorkspaces.find((item) => item.path === path)
    )?.treeMode ?? "editable"
  );
}

export function setWorkspaceTreeMode(
  state: WorkspaceHistoryState,
  path: string,
  treeMode: TreeMode,
): WorkspaceHistoryState {
  const update = (workspace: RememberedWorkspace) =>
    workspace.path === path ? { ...workspace, treeMode } : workspace;
  return {
    ...state,
    openWorkspaces: state.openWorkspaces.map(update),
    recentWorkspaces: state.recentWorkspaces.map(update),
  };
}

export function getWorkspaceShowHidden(
  state: WorkspaceHistoryState,
  path: string,
): boolean {
  return (
    [...state.openWorkspaces, ...state.recentWorkspaces].find((item) => item.path === path)
      ?.showHidden === true
  );
}

export function setWorkspaceShowHidden(
  state: WorkspaceHistoryState,
  path: string,
  showHidden: boolean,
): WorkspaceHistoryState {
  const update = (workspace: RememberedWorkspace) =>
    workspace.path === path ? { ...workspace, showHidden } : workspace;
  return {
    ...state,
    openWorkspaces: state.openWorkspaces.map(update),
    recentWorkspaces: state.recentWorkspaces.map(update),
  };
}

export function getWorkspaceImageDirectory(
  state: WorkspaceHistoryState,
  path: string,
): string | null {
  const workspace = [...state.openWorkspaces, ...state.recentWorkspaces].find(
    (item) => item.path === path,
  );
  return normalizeWorkspaceImageDirectoryPath(workspace?.imageDirectoryPath);
}

export function setWorkspaceImageDirectory(
  state: WorkspaceHistoryState,
  path: string,
  directoryPath: string | null,
): WorkspaceHistoryState {
  const imageDirectoryPath = normalizeWorkspaceImageDirectoryPath(directoryPath);
  const update = (workspace: RememberedWorkspace) =>
    workspace.path === path ? { ...workspace, imageDirectoryPath } : workspace;
  return {
    ...state,
    openWorkspaces: state.openWorkspaces.map(update),
    recentWorkspaces: state.recentWorkspaces.map(update),
  };
}

export function forgetOpenWorkspace(
  state: WorkspaceHistoryState,
  path: string,
): WorkspaceHistoryState {
  const openWorkspaces = state.openWorkspaces.filter(
    (workspace) => workspace.path !== path,
  );
  return {
    ...state,
    openWorkspaces,
    activeWorkspacePath:
      state.activeWorkspacePath === path
        ? (openWorkspaces.at(-1)?.path ?? null)
        : state.activeWorkspacePath,
  };
}

export function activateRememberedWorkspace(
  state: WorkspaceHistoryState,
  path: string,
): WorkspaceHistoryState {
  if (!state.openWorkspaces.some((workspace) => workspace.path === path)) return state;
  return { ...state, activeWorkspacePath: path };
}

export function rememberFile(
  state: WorkspaceHistoryState,
  file: { readonly path: string; readonly name: string },
  now = Date.now(),
): WorkspaceHistoryState {
  const remembered: RememberedFile = { ...file, lastOpenedAt: now };
  return {
    ...state,
    recentFiles: [
      remembered,
      ...state.recentFiles.filter((item) => item.path !== file.path),
    ].slice(0, MAX_RECENT_ITEMS),
  };
}
