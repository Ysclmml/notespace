import { normalizeSessionSnapshot, type SessionSnapshot } from "./sessionSnapshot";
import type { AppState } from "../../app/state/model";
import { pathAfterRename } from "../workspace/renameEntry";

export interface Layout {
  name: string;
  snapshot: SessionSnapshot;
}
const key = "notespace.layouts.v1";
export const MAX_LAYOUTS = 10;
export const MAX_LAYOUT_TABS = 24;

// Compare live groups, not a normalized snapshot: dropping an untitled tab
// would otherwise make a different layout look identical. Never read bodies.
export function findOpenLayout(state: AppState, snapshot: SessionSnapshot) {
  const { groups, activeGroupIndex } = snapshot;
  const active = groups[activeGroupIndex];
  if (!active) return;
  let match;
  for (let start = state.editorGroups.length - groups.length; start >= 0; start--) {
    const same = groups.every((saved, i) => {
      const group = state.editorGroups[start + i]!;
      return (
        group.tabIds.length === saved.tabs.length &&
        (saved.tabs.length > 0 || !!group.keepEmpty) &&
        saved.tabs.every(
          (tab, j) => state.tabs[group.tabIds[j]!]!.current.path === tab.path,
        )
      );
    });
    if (!same) continue;
    const group = state.editorGroups[start + activeGroupIndex]!;
    const target = { groupId: group.id, tabId: group.tabIds[active.activeTabIndex] };
    if (group.id === state.activeEditorGroupId) return target;
    match ??= target;
  }
  return match;
}

function normalize(raw: unknown): Layout[] {
  if (!Array.isArray(raw)) return [];
  const layouts: Layout[] = [];
  for (const value of raw) {
    if (!value || typeof value.name !== "string") continue;
    const name = value.name.trim().slice(0, 40);
    const snapshot = normalizeSessionSnapshot(value.snapshot);
    if (!name || !snapshot || layouts.some((l) => l.name === name)) continue;
    const count = snapshot.groups.reduce((n, g) => n + g.tabs.length, 0);
    if (!count || count > MAX_LAYOUT_TABS) continue;
    layouts.push({
      name,
      snapshot: { ...snapshot, workspacePaths: [], activeWorkspacePath: null },
    });
    if (layouts.length >= MAX_LAYOUTS) break;
  }
  return layouts;
}
export function readLayouts(): Layout[] {
  try {
    return normalize(JSON.parse(localStorage.getItem(key) ?? "[]"));
  } catch {
    return [];
  }
}
export function writeLayouts(layouts: Layout[]) {
  try {
    const clean = normalize(layouts);
    if (clean.length !== layouts.length) return false;
    const json = JSON.stringify(clean);
    if (json.length > 512 * 1024) return false;
    localStorage.setItem(key, json);
    return true;
  } catch {
    return false;
  }
}
export function moveLayouts(from: string, to: string) {
  const layouts = readLayouts();
  if (!layouts.length) return true;
  return writeLayouts(
    layouts.map(({ name, snapshot }) => ({
      name,
      snapshot: {
        ...snapshot,
        groups: snapshot.groups.map((g) => ({
          ...g,
          tabs: g.tabs.map((t) => ({ ...t, path: pathAfterRename(t.path, from, to) })),
        })),
      },
    })),
  );
}
