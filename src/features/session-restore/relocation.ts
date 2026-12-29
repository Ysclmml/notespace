import type {
  DesktopAdapter,
  EditableDocumentResult,
  WorkspaceNode,
} from "../../infrastructure/tauri/desktopAdapter";
import type { SessionSnapshot } from "./sessionSnapshot";

// Unix v1 disk revision: mtime, length, device, inode, ctime and its nanos.
// A rename changes ctime. Keep the first four fields together so inode reuse,
// edits and other revision formats fail closed. Never match just a filename.
export function moveIdentity(revision?: string) {
  return revision?.match(
    /^v1-([a-f0-9]{1,32}(?:-[a-f0-9]{1,16}){3})-[a-f0-9]{1,16}-[a-f0-9]{1,16}$/u,
  )?.[1];
}

export function validIdentity(value: unknown): string | undefined {
  return typeof value === "string" && /^[a-f0-9]{1,32}(?:-[a-f0-9]{1,16}){3}$/u.test(value)
    ? value
    : undefined;
}

export function workspaceFiles(nodes: readonly WorkspaceNode[]): string[] {
  const paths: string[] = [];
  function visit(items: readonly WorkspaceNode[]) {
    for (const item of items) {
      if (item.kind === "directory") visit(item.children ?? []);
      else if (item.kind === "markdown" || item.kind === "text") paths.push(item.path);
    }
  }
  visit(nodes);
  return paths;
}

export function mappedWorkspaceFiles(
  oldRoot: string,
  newRoot: string,
  nodes: readonly WorkspaceNode[],
  missing: readonly string[],
) {
  const paths = new Set(workspaceFiles(nodes));
  const prefix = oldRoot.replace(/[\\/]+$/u, "") + (oldRoot.includes("\\") ? "\\" : "/");
  const root = newRoot.replace(/[\\/]+$/u, "");
  const result = new Map<string, string>();
  for (const old of missing) {
    if (!old.startsWith(prefix)) continue;
    const relative = old.slice(prefix.length);
    if (
      !relative ||
      relative.split(/[\\/]/u).some((part) => !part || part === ".." || part === ".")
    )
      continue;
    const target = root + (newRoot.includes("\\") ? "\\" : "/") + relative;
    // Only remap a path actually enumerated by this workspace.
    if (paths.has(target)) result.set(old, target);
  }
  return result;
}

type RestoreAdapter = Pick<DesktopAdapter, "openDocument" | "inspectDocuments">;
export type RestoreTree = () => Promise<readonly WorkspaceNode[]>;

export async function findMovedDocuments(
  snapshot: SessionSnapshot,
  missing: readonly string[],
  adapter: RestoreAdapter,
  tree: RestoreTree,
  current: () => boolean,
): Promise<Map<string, EditableDocumentResult>> {
  const results = new Map<string, EditableDocumentResult>();
  if (!missing.length || !adapter.inspectDocuments) return results;
  const tabs = snapshot.groups.flatMap((group) => group.tabs);
  const wanted = new Map<string, Set<string>>();
  for (const { path, identity } of tabs) {
    if (!identity || !missing.includes(path)) continue;
    const paths = wanted.get(identity) ?? new Set<string>();
    paths.add(path);
    wanted.set(identity, paths);
  }
  if (!wanted.size) return results;
  try {
    const missingNow = new Set(
      (await adapter.inspectDocuments(missing))
        .filter((item) => item.status === "missing")
        .map((item) => item.path),
    );
    if (!current() || !tabs.some((tab) => tab.identity && missingNow.has(tab.path)))
      return results;
    const paths = [...new Set(workspaceFiles(await tree()))];
    // Limit startup I/O, never infer uniqueness from a partial scan.
    if (!current() || paths.length > 4096) return results;
    const matches = new Map<string, string | null>();
    for (let i = 0; i < paths.length; i += 256) {
      if (!current()) return results;
      const batch = paths.slice(i, i + 256);
      const entries = await adapter.inspectDocuments(batch);
      const requested = new Set(batch);
      if (
        entries.length !== batch.length ||
        entries.some((entry) => !requested.delete(entry.path))
      )
        return results;
      for (const item of entries) {
        const key = moveIdentity(item.revision);
        if (item.status !== "present" || !key || !wanted.has(key)) continue;
        matches.set(key, matches.has(key) ? null : item.path);
      }
    }
    for (const [key, path] of matches) {
      if (!current()) break;
      const sources = wanted.get(key)!;
      const old = [...sources][0]!;
      if (
        !path ||
        sources.size !== 1 ||
        !missingNow.has(old) ||
        tabs.some((tab) => tab.path === path)
      )
        continue;
      try {
        const file = await adapter.openDocument(path);
        if (!current()) break;
        if (
          file.status === "editable" &&
          file.path === path &&
          moveIdentity(file.diskRevision) === key
        )
          results.set(old, file);
      } catch {
        /* A second move or an unavailable volume stays recoverable. */
      }
    }
  } catch {
    /* Metadata is optional. Leave all unresolved entries in the notice. */
  }
  return results;
}
