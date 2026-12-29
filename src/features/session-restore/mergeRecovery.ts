import type { AppState } from "../../app/state/model";
import { insertInOrder } from "../../app/state/restoredOrder";
import {
  MAX_SESSION_GROUPS,
  MAX_SESSION_TABS,
  normalizeSessionSnapshot,
  type SessionSnapshot,
} from "./sessionSnapshot";

type Issue = { readonly kind: "workspace" | "document"; readonly path: string };

// Keep unresolved positions across restarts without storing any draft text.
// Only splice failed paths back into the live snapshot, never closed tabs.
export function retainMissing(
  live: SessionSnapshot,
  initial: SessionSnapshot | null,
  state: AppState,
  issues: readonly Issue[],
): SessionSnapshot {
  if (!initial || !issues.length) return live;
  const missing = new Set(issues.filter((i) => i.kind === "document").map((i) => i.path));
  const roots = issues.filter((i) => i.kind === "workspace").map((i) => i.path);
  const existing = new Set(live.groups.flatMap((group) => group.tabs.map((t) => t.path)));
  const groupIds = state.editorGroups
    .filter(
      (g) =>
        g.keepEmpty ||
        g.tabIds.some((id) => !state.tabs[id]?.current.path.startsWith("untitled://")),
    )
    .map((g) => g.id);
  const groups = live.groups.map((group, i) => ({
    ...group,
    id: groupIds[i],
    tabs: [...group.tabs],
  }));
  const active = groups[live.activeGroupIndex];
  let remaining =
    MAX_SESSION_TABS - live.groups.reduce((sum, group) => sum + group.tabs.length, 0);
  for (const [i, saved] of initial.groups.entries()) {
    const id = "restored-group-" + (i + 1);
    let group = groups.find((g) => g.id === id);
    for (const [j, tab] of saved.tabs.entries()) {
      if (!remaining || !missing.has(tab.path) || existing.has(tab.path)) continue;
      if (!group && groups.length >= MAX_SESSION_GROUPS) break;
      remaining--;
      if (!group) {
        group = { id, tabs: [], activeTabIndex: -1 };
        insertInOrder(groups, group, (g) => g.id ?? "");
      }
      const at = Math.min(j, group.tabs.length);
      if (group.activeTabIndex >= at) group.activeTabIndex++;
      if (
        group.activeTabIndex === -1 ||
        (!live.groups.length && j === saved.activeTabIndex)
      )
        group.activeTabIndex = at;
      group.tabs.splice(at, 0, tab);
    }
  }
  return (
    normalizeSessionSnapshot({
      ...live,
      workspacePaths: [...live.workspacePaths, ...roots],
      groups,
      activeGroupIndex: active ? groups.indexOf(active) : initial.activeGroupIndex,
    }) ?? live
  );
}
