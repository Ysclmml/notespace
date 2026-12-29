import { expect, it } from "vitest";
import {
  appStateReducer,
  createInitialAppState,
  selectEditorGroups,
  openPreviewTab,
  openInNewTab,
  editDocument,
  closeTab,
  createViewState,
  updateView,
  activateTab,
  moveTabRight,
  type AppStateAction,
  type OpenDocument,
} from ".";
import { tabsToClose } from "../../features/editor-groups/tabClosing";
import { quickCandidates } from "../../features/workspace/quickCandidates";
import { buildSessionSnapshot } from "../../features/session-restore/sessionSnapshot";
const roots = ["/team", "/team/nested", "/other"];
const focus = (root: string | null): AppStateAction => ({
  type: "workspace/scope",
  root,
  roots,
});
const doc = (path: string): OpenDocument => ({
  path,
  text: "正文",
  kind: "markdown",
  language: "markdown",
  mode: "normal",
  diskMtimeMs: 1,
});
const reduce = (...actions: AppStateAction[]) =>
  actions.reduce(appStateReducer, createInitialAppState());
const openA = openPreviewTab("a", doc("/team/a.md"));
const openB = openPreviewTab("b", doc("/team/nested/a.md"));
it("isolates an empty workspace from hidden previews and scopes tab actions by the longest root", () => {
  const empty = reduce(openA, focus("/team/nested"));
  expect(empty.activeTabId).toBeNull();
  expect(selectEditorGroups(empty)[0]?.tabs).toHaveLength(0);
  const nested = appStateReducer(empty, openB);
  expect(nested.tabOrder).toEqual(["a", "b"]);
  expect(nested.activeTabId).toBe("b");
  expect(tabsToClose(nested, "b", "all")).toEqual(["b"]);
  expect(tabsToClose(nested, "b", "left")).toEqual([]);
  expect(
    quickCandidates(nested, [], [{ name: "a.md", path: "/team/a.md" }], "", false).map(
      (i) => i.tabId,
    ),
  ).toEqual(["b"]);
  expect(appStateReducer(nested, closeTab("b")).activeTabId).toBeNull();
  const snapshot = buildSessionSnapshot(nested, {
    workspacePaths: roots,
    activeWorkspacePath: "/team/nested",
  });
  expect(snapshot.groups[0]?.tabs.map((t) => t.path)).toEqual([
    "/team/a.md",
    "/team/nested/a.md",
  ]);
  expect(appStateReducer(nested, focus(null)).tabOrder).toEqual(["a", "b"]);
});
it("restores the most recent tab and its exact view while preserving dirty data and group placement", () => {
  const view = createViewState({
    visualScrollTop: 804.5,
    visualSelectionFrom: 17,
    visualSelectionTo: 21,
  });
  const a = reduce(
    openA,
    editDocument("/team/a.md", "中文草稿"),
    updateView("a", view),
    openInNewTab("c", doc("/team/c.md"), true),
    activateTab("a"),
  );
  const b = appStateReducer(appStateReducer(a, focus("/team/nested")), openB);
  const back = appStateReducer(b, focus("/team"));
  expect(back.activeTabId).toBe("a");
  expect(back.tabs.a?.current.view).toEqual(view);
  expect(back.sessions["/team/a.md"]).toMatchObject({ text: "中文草稿", dirty: true });
  expect(back.sessions).toBe(b.sessions);
  expect(selectEditorGroups(back)[0]?.tabs.map((t) => t.id)).toEqual(["a", "c"]);
  const split = appStateReducer(back, moveTabRight("c", "right"));
  const focused = appStateReducer(split, focus("/team/nested"));
  expect(focused.activeTabId).toBe("b");
  expect(selectEditorGroups(focused)).toHaveLength(1);
  const restored = appStateReducer(focused, focus("/team"));
  expect(restored.activeTabId).toBe("c");
  expect(selectEditorGroups(restored).map((g) => g.activeTab?.id)).toEqual(["a", "c"]);
});
it("keeps new drafts local until Save As and follows explicit cross-root navigation", () => {
  const a = reduce(
    focus("/team"),
    openA,
    openInNewTab("u", doc("untitled://草稿.md"), true),
  );
  const b = appStateReducer(a, openB);
  expect(b.workspaceFocus?.root).toBe("/team/nested");
  expect(selectEditorGroups(b)[0]?.tabs.map((t) => t.id)).toEqual(["b"]);
  const back = appStateReducer(b, focus("/team"));
  expect(back.activeTabId).toBe("u");
  expect(
    appStateReducer(back, openInNewTab("x", doc("/outside.md"), true)).workspaceFocus,
  ).toBeUndefined();
});
