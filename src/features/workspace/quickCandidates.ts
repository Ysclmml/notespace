import { scopeOwner, visibleInScope } from "../../app/state/workspaceFocus";
import type { AppState, Tab } from "../../app/state";
import type { QuickOpenCandidate } from "./QuickOpen";

export interface ClosedFile {
  path: string;
  groupId?: string;
  view: Tab["current"]["view"];
}

function standalone(path: string, name: string): QuickOpenCandidate {
  return {
    workspace: { name: path.slice(0, -name.length - 1), path: "" },
    node: {
      path,
      name,
      kind: /\.(?:md|markdown)$/iu.test(path) ? "markdown" : "text",
      relativePath: name,
    },
  };
}

export function pathTerms(query: string) {
  return query.trim().split(/[/\\]/u).filter(Boolean);
}

function compact(s: string) {
  return s.replace(/[\s_-]+/gu, "");
}

/** A slash means a new path component, even when intermediate folders are omitted. */
export function matchingParts(parts: string[], terms: string[]) {
  const hits = new Map<number, string>();
  let index = parts.length - 1;
  for (let i = terms.length - 1; i >= 0; i--) {
    const term = terms[i]!;
    const search = compact(term.toLowerCase());
    while (index >= 0) {
      const part = parts[index]!.toLowerCase();
      if (part.includes(term.toLowerCase()) || (search && compact(part).includes(search)))
        break;
      index--;
    }
    if (index < 0) return;
    hits.set(index--, term);
  }
  return hits;
}

export function quickCandidates(
  state: AppState,
  files: readonly QuickOpenCandidate[],
  recent: readonly { path: string; name: string }[],
  query: string,
  tabsOnly: boolean,
  scope?: (path: string) => boolean,
) {
  const needle = query.trim().replaceAll("\\", "/").toLowerCase();
  const terms = pathTerms(needle);
  const relaxedNeedle = compact(needle);
  const exact: QuickOpenCandidate[] = [],
    relaxed: QuickOpenCandidate[] = [],
    nested: QuickOpenCandidate[] = [];
  const seen = new Set<string>();
  const limit = tabsOnly ? Number.MAX_SAFE_INTEGER : 40;
  const offer = (item: QuickOpenCandidate) => {
    const { path, relativePath } = item.node;
    if ((!tabsOnly && seen.has(path)) || (scope && !scope(path))) return;
    if (
      state.workspaceFocus &&
      (item.tabId
        ? !visibleInScope(state, state.tabs[item.tabId]!)
        : scopeOwner(state.workspaceFocus, path) !== state.workspaceFocus.root)
    )
      return;
    const label = (item.workspace.name + "/" + relativePath)
      .replaceAll("\\", "/")
      .toLowerCase();
    if (!needle || label.includes(needle)) exact.push(item);
    else if (
      relaxedNeedle &&
      relaxed.length < limit &&
      compact(label).includes(relaxedNeedle)
    )
      relaxed.push(item);
    else if (
      terms.length > 1 &&
      nested.length < limit &&
      matchingParts(label.split("/"), terms)
    )
      nested.push(item);
    else return;
    seen.add(path);
  };
  const recentIndex = new Map(recent.map((file, i) => [file.path, i]));
  const open = state.editorGroups.flatMap((group, index) =>
    group.tabIds.map((tabId) => {
      const { path, documentId } = state.tabs[tabId]!.current;
      const name = path.split(/[/\\]/u).at(-1)!;
      return {
        ...standalone(path, name),
        tabId,
        group: index + 1,
        dirty: state.sessions[documentId]?.dirty,
      };
    }),
  );
  if (!tabsOnly)
    open.sort(
      (a, b) =>
        (recentIndex.get(a.node.path) ?? Infinity) -
        (recentIndex.get(b.node.path) ?? Infinity),
    );
  for (const tab of open) {
    offer(tab);
    if (exact.length === limit) return exact;
  }
  if (!tabsOnly) {
    for (const file of recent) {
      if (exact.length === limit) break;
      offer({ ...standalone(file.path, file.name), recent: true });
    }
    for (const item of files) {
      if (exact.length === limit) break;
      offer(item);
    }
  }
  return exact.concat(relaxed, nested).slice(0, limit);
}

/** Present the shortest unambiguous parent, keeping the path for opening and hints. */
export function parentCaptions(
  entries: readonly { name: string; path: string }[],
  { duplicatesOnly = false } = {},
) {
  const names = new Map<string, Map<string, string[]>>();
  const captions = new Map<string, string>();
  for (const { name, path } of entries) {
    if (path.startsWith("untitled:")) continue;
    const group = names.get(name) ?? new Map<string, string[]>();
    group.set(path, path.replaceAll("\\", "/").split("/").slice(0, -1));
    names.set(name, group);
  }
  for (const group of names.values()) {
    if (duplicatesOnly && group.size < 2) continue;
    const pending = new Set(group.keys());
    for (let n = 1; pending.size; n++) {
      const counts = new Map<string, number>();
      for (const parts of group.values()) {
        const suffix = parts.slice(-n).join("/") || "/";
        counts.set(suffix, (counts.get(suffix) ?? 0) + 1);
      }
      for (const path of pending) {
        const parts = group.get(path)!;
        const suffix = parts.slice(-n).join("/") || "/";
        if (counts.get(suffix) === 1 || n >= parts.length) {
          captions.set(path, suffix);
          pending.delete(path);
        }
      }
    }
  }
  return captions;
}
