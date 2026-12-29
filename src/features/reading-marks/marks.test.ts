import { it, expect } from "vitest";
import { sectionMarks, excerpt, sourceLink, sameMark } from "./marks";
import { extractOutline, findMarkdownAnchorPosition } from "../workspace/outlineModel";
import { resolveWorkspaceLink } from "../navigation/resolveWorkspaceLink";

it("copies a portable quote into a saved note with a resolvable section target", () => {
  const note = "/笔记/摘录/摘要.md";
  const mark = {
    path: "/笔记/来源 (1).md",
    anchor: "甲-1",
    title: "甲",
    selection: { quote: "摘录", from: 0, to: 2 },
  };
  const href = excerpt(mark, note).split("](").at(-1)!.trim().slice(0, -1);
  expect(href).toBe("../来源%20%281%29.md#甲-1");
  expect(resolveWorkspaceLink(note, href, [])).toEqual({
    kind: "internal",
    path: mark.path,
    anchor: mark.anchor,
  });
});

it("links the selected duplicate heading from an unsaved excerpt", () => {
  const text = "要点\n===\n\n## 要点\n\n正文\n",
    path = "/my book/笔记 (#).md";
  const [first, second] = sectionMarks(path, extractOutline(text));
  expect(sameMark(first!, second!)).toBe(false);
  const href = sourceLink(second!).split("](").at(-1)!.slice(0, -1);
  expect(resolveWorkspaceLink("untitled://摘录.md", href, [])).toEqual({
    kind: "internal",
    path,
    anchor: "要点-1",
  });
  expect(findMarkdownAnchorPosition(text, second!.anchor)).toBe(text.indexOf("##"));
  expect(
    excerpt({ ...second!, selection: { from: 1, to: 7, quote: "![图](x)\n# 注释" } }),
  ).toContain("> \\!\\[图\\](x)\n> \\# 注释\n\n[");
});
