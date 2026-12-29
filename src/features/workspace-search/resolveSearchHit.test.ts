import { it, expect } from "vitest";
import { resolveSearchHit } from "./resolveSearchHit";
const hit = {
  path: "a.md",
  rootPath: "/",
  relativePath: "a.md",
  line: 2,
  column: 3,
  matchLength: 2,
  snippet: "中文查找内容",
  snippetMatchStart: 2,
  snippetMatchEnd: 4,
};
it("checks the current draft before navigation, preferring context over repeated words", () => {
  const text = "查找\r\n中文查找内容\r\n";
  expect(resolveSearchHit(text, hit)).toEqual({ line: 2, position: 6 });
  expect(resolveSearchHit("😀\r\n" + text, hit)).toEqual({ line: 3, position: 10 });
  expect(resolveSearchHit("前缀被改了查找", hit)).toEqual({ line: 1, position: 5 });
  expect(resolveSearchHit("甲查找\n查找", hit)).toBeNull();
  expect(resolveSearchHit("已经删除", hit)).toBeNull();
});
it("uses the visible match range for clipped snippets, never guessing a clipped regex match", () => {
  const long = {
    ...hit,
    column: 80,
    snippet: "…中文查找内容…",
    snippetMatchStart: 3,
    snippetMatchEnd: 5,
  };
  expect(resolveSearchHit("a\n乱\n中文查找内容!", long)).toEqual({ position: 6, line: 3 });
  expect(resolveSearchHit("查找", { ...long, matchLength: 400 })).toBeNull();
});
