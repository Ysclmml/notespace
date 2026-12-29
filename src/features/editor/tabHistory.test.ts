import { expect, it } from "vitest";
import {
  createInitialAppState,
  appStateReducer,
  openInNewTab,
  closeTab,
  editDocument,
} from "../../app/state";
import { TabHistoryCache } from "./tabHistory";

it("isolates history by editor and tab even for identical text, retiring replaced and closed entries", () => {
  const cache = new TabHistoryCache();
  let state = appStateReducer(
    createInitialAppState(),
    openInNewTab("first", { path: "/a.md", mode: "normal", text: "正文", diskMtimeMs: 1 }),
  );
  const id = state.sessions["/a.md"]!.editorKey;
  const slot = cache.forTab("first", id);
  cache.save(slot, "source", "正文", "one", 30);
  cache.save(slot, "visual", "正文", "two", 30);
  cache.retain(state);
  expect(cache.read(slot, "visual", "正文")?.data).toBe("two");
  expect(cache.read(slot, "source", "正文")?.data).toBe("one");
  expect(cache.read(cache.forTab("other", id), "source", "正文")).toBeUndefined();
  expect(cache.read(cache.forTab("first", id + 1), "source", "正文")).toBeUndefined();
  expect(cache.read(slot, "source", "编辑")).toBeUndefined();
  state = appStateReducer(state, editDocument("/a.md", "编辑"));
  cache.retain(state);
  expect(cache.read(slot, "visual", "正文")).toBeUndefined();
  cache.save(slot, "visual", "编辑", "latest", 30);
  cache.retain(appStateReducer(state, closeTab("first")));
  expect(cache.read(slot, "visual", "编辑")).toBeUndefined();
});
it("bounds inactive surfaces by count and estimated size without evicting others on oversize", () => {
  const cache = new TabHistoryCache(16, 400);
  for (let i = 0; i < 48; i++)
    cache.save(cache.forTab(String(i), i), "visual", "文", i, 20);
  const peek = (i: number) => cache.read(cache.forTab(String(i), i), "visual", "文")?.data;
  expect(peek(31)).toBeUndefined();
  for (let i = 32; i < 48; i++) expect(peek(i)).toBe(i);
  cache.save(cache.forTab("a", 50), "source", "文", 50, 370);
  expect(peek(46)).toBeUndefined();
  expect(peek(47)).toBe(47);
  cache.save(cache.forTab("b", 51), "source", "文", 51, 400);
  expect(peek(47)).toBe(47);
});
