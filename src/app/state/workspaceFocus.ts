import { pathIsAtOrBelow } from "../../features/workspace/workspaceLocation";
import type { AppState, Tab } from "./model";

type Focus = NonNullable<AppState["workspaceFocus"]>;

export function scopeOwner(scope: Focus, path: string) {
  return scope.roots.find((root) => pathIsAtOrBelow(path, root));
}

function owner(scope: Focus, tab: Tab) {
  return tab.current.path.startsWith("untitled://")
    ? tab.draftRoot
    : scopeOwner(scope, tab.current.path);
}

export function visibleInScope(state: AppState, tab: Tab) {
  const scope = state.workspaceFocus;
  return !scope || owner(scope, tab) === scope.root;
}

// Only run on a scope or group change. Never touch document contents, the tab
// order or a tab's view. Null active IDs give a new workspace a real empty page.
export function switchScope(
  state: AppState,
  root: string | null,
  roots: readonly string[],
) {
  const recent = new Set<string>();
  const remember = (id: string | null) => {
    if (id && state.tabs[id]) recent.add(id);
  };
  remember(state.activeTabId);
  for (const group of state.editorGroups) remember(group.activeTabId);
  state.workspaceFocus?.recent.forEach(remember);
  const visits = state.navigation.visits;
  for (let i = state.navigation.index; i >= 0; i--) remember(visits[i]?.tabId ?? null);
  const next = { ...state };
  if (root)
    next.workspaceFocus = {
      root,
      roots: [...roots].sort((a, b) => b.length - a.length),
      recent: [...recent],
    };
  else delete next.workspaceFocus;
  const candidates = [...recent].filter((id) => visibleInScope(next, state.tabs[id]!));
  const groups = state.editorGroups.map((group) => {
    const activeTabId =
      candidates.find((id) => group.tabIds.includes(id)) ??
      group.tabIds.find((id) => visibleInScope(next, state.tabs[id]!)) ??
      null;
    return activeTabId === group.activeTabId ? group : { ...group, activeTabId };
  });
  const focused =
    groups.find((g) => g.activeTabId && g.activeTabId === candidates[0]) ??
    groups.find((g) => g.id === state.activeEditorGroupId && g.activeTabId) ??
    groups.find((g) => g.activeTabId) ??
    groups.find((g) => g.id === state.activeEditorGroupId)!;
  return {
    ...next,
    editorGroups: groups,
    activeEditorGroupId: focused.id,
    activeTabId: focused.activeTabId,
  };
}

// Explicit navigation follows the destination. Implicit neighbours chosen by
// closing a tab must never pull another workspace into view.
export function reconcileScope(previous: AppState, next: AppState, follow: boolean) {
  const scope = next.workspaceFocus;
  if (!scope || next === previous) return next;
  const tab = next.activeTabId && next.tabs[next.activeTabId];
  if (follow && tab && !visibleInScope(next, tab)) {
    return switchScope(
      {
        ...next,
        workspaceFocus: {
          ...scope,
          recent: [previous.activeTabId, ...scope.recent].filter(
            (id): id is string => !!id,
          ),
        },
      },
      owner(scope, tab) ?? null,
      scope.roots,
    );
  }
  if (next.editorGroups === previous.editorGroups && follow) return next;
  if (
    !next.editorGroups.some(
      (g) => g.activeTabId && !visibleInScope(next, next.tabs[g.activeTabId]!),
    )
  )
    return next;
  return switchScope(next, scope.root, scope.roots);
}
