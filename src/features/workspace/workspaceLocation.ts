import type { WorkspaceSelection } from "../../infrastructure/tauri/desktopAdapter";

export function comparablePath(path: string): string {
  const normalized = path.replaceAll("\\", "/").replace(/\/+$/u, "");
  return /^[a-z]:\//iu.test(normalized)
    ? normalized.toLocaleLowerCase("en-US")
    : normalized;
}

export function pathIsAtOrBelow(path: string, parentPath: string): boolean {
  const candidate = comparablePath(path);
  const parent = comparablePath(parentPath);
  return candidate === parent || candidate.startsWith(`${parent}/`);
}

export function owningRoot(
  path: string,
  workspaces: readonly { selection: { path: string } }[],
) {
  let owner: string | undefined;
  for (const { selection } of workspaces) {
    if (
      (!owner || selection.path.length > owner.length) &&
      pathIsAtOrBelow(path, selection.path)
    ) {
      owner = selection.path;
    }
  }
  return owner;
}

export function revealLocationKey() {
  if (/Mac|iPhone|iPad/.test(navigator.platform)) return "workspace.revealFinder";
  if (/Win/.test(navigator.platform)) return "workspace.revealExplorer";
  return "workspace.revealLocation";
}

// Only native, absolute document paths have a containing workspace. On POSIX a
// backslash can be part of a filename. Preserve the original spelling for IPC.
export function containingFolder(path: string): WorkspaceSelection | null {
  const posix = path.startsWith("/");
  if (!posix && !/^(?:[a-z]:[\\/]|\\\\)/iu.test(path)) return null;
  const separator = posix ? /\//u : /[\\/]/u;
  const parts = path.split(separator);
  const file = parts.pop();
  if (!file) return null;
  const end = path.length - file.length - 1;
  const name = parts.at(-1);
  const root = end === 0 || (!posix && name?.endsWith(":"));
  const folder = path.slice(0, root ? end + 1 : end);
  return { path: folder, name: root || !name ? folder : name };
}
