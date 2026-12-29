import type { WorkspaceNode } from "../../infrastructure/tauri/desktopAdapter";
import type { RememberedWorkspace, WorkspaceHistoryState } from "./workspaceHistory";

export function pathAfterRename(path: string, from: string, to: string): string {
  const separator = from.includes("\\") && !from.startsWith("/") ? "\\" : "/";
  return path === from || path.startsWith(from + separator)
    ? to + path.slice(from.length)
    : path;
}

export function siblingPath(path: string, name: string): string {
  return path.slice(0, Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1) + name;
}

function basename(path: string): string {
  return path.split(/[/\\]/u).at(-1) ?? path;
}

export function renamedNodes(
  nodes: readonly WorkspaceNode[],
  from: string,
  to: string,
): readonly WorkspaceNode[] {
  return nodes.map((node) => {
    if (node.path === from) {
      const name = basename(to);
      const relativePath = siblingPath(node.relativePath, name);
      const move = (child: WorkspaceNode): WorkspaceNode => ({
        ...child,
        path: to + child.path.slice(from.length),
        relativePath: relativePath + child.relativePath.slice(node.relativePath.length),
        ...(child.children ? { children: child.children.map(move) } : {}),
      });
      return { ...move(node), name };
    }
    return node.children && pathAfterRename(from, node.path, "") !== from
      ? { ...node, children: renamedNodes(node.children, from, to) }
      : node;
  });
}

export function renamedHistory(
  history: WorkspaceHistoryState,
  from: string,
  to: string,
): WorkspaceHistoryState {
  const rename = (path: string) => pathAfterRename(path, from, to);
  const update = <T extends { path: string; name: string }>(items: readonly T[]) => {
    const seen = new Set<string>();
    return items.flatMap((item) => {
      const path = rename(item.path);
      if (seen.has(path)) return [];
      seen.add(path);
      return [path === item.path ? item : { ...item, path, name: basename(path) }];
    });
  };
  const directory = (item: RememberedWorkspace) =>
    item.imageDirectoryPath
      ? { ...item, imageDirectoryPath: rename(item.imageDirectoryPath) }
      : item;
  return {
    ...history,
    openWorkspaces: history.openWorkspaces.map(directory),
    recentWorkspaces: update(history.recentWorkspaces).map(directory),
    recentFiles: update(history.recentFiles),
  };
}
