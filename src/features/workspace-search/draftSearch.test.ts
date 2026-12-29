import { expect, it } from "vitest";
import {
  appStateReducer,
  createInitialAppState,
  openInNewTab,
  editDocument,
} from "../../app/state";
import { searchDrafts } from "./draftSearch";
import { resolveSearchHit } from "./resolveSearchHit";

it("matches literal draft text once per session, including untitled notes, without touching clean disk results", async () => {
  let state = createInitialAppState();
  const path = "untitled://笔记.md";
  for (const [tab, document] of [
    ["a", path],
    ["b", path],
    ["c", "/disk.md"],
  ] as const)
    state = appStateReducer(
      state,
      openInNewTab(tab, { path: document, text: "[a].", mode: "normal", diskMtimeMs: 0 }),
    );
  const text = "A!\r\n正文[A].";
  state = appStateReducer(state, editDocument(path, text));
  const response = await searchDrafts(state, "[a].", false);
  expect(response.searchedFiles).toBe(1);
  expect(response.matches).toHaveLength(1);
  expect(resolveSearchHit(text, response.matches[0]!)).toEqual({ line: 2, position: 6 });
  expect((await searchDrafts(state, "[a].", true)).matches).toHaveLength(0);
  const many = await searchDrafts(
    appStateReducer(state, editDocument(path, "例\n".repeat(202))),
    "例",
    false,
  );
  expect(many.matches).toHaveLength(200);
  expect(many.truncated).toBe(true);
});
