import { describe, expect, it, vi } from "vitest";
import { headingLinks, linkFiles, linkMarkdown, linkQuery } from "./linkCompletion";
import { extractOutline, findMarkdownAnchorPosition } from "../workspace/outlineModel";

describe("local Markdown link suggestions", () => {
  it("consumes existing closing delimiters and leaves image, escaped and remote syntax untouched", () => {
    expect(linkQuery("a [[标题", 6, "]]")).toEqual({ query: "标题", from: 2, to: 8 });
    expect(linkQuery("[text](ab", 9, ")")).toEqual({
      query: "ab",
      from: 0,
      to: 10,
      label: "text",
    });
    for (const p of [
      "![logo](",
      "\\[[",
      "[[x]]",
      "[url](https:",
      "[url](//example",
      "[[a\nb",
    ]) {
      expect(linkQuery(p, p.length, "")).toBeNull();
    }
  });
  it("ranks exact names, skips self, code and duplicate paths and encodes Markdown delimiters", () => {
    const files = [
      "目标更多.md",
      "目标.md",
      "src.md",
      "目标.md",
      "目标.txt",
      "A #1(2).md",
    ].map((name) => ({
      workspace: { path: "/w", name: "w" },
      node: {
        kind: name.endsWith(".txt") ? ("text" as const) : ("markdown" as const),
        name,
        path: "/w/" + name,
        relativePath: name,
      },
    }));
    const read = vi.fn();
    expect(linkFiles({ files, read }, "/w/src.md", "目标").map((x) => x.label)).toEqual([
      "目标",
      "目标更多",
    ]);
    expect(linkFiles({ files, read }, "/w/src.md", "")).toHaveLength(3);
    const [target] = linkFiles({ files, read }, "/w/sub/src.md", "A");
    expect(linkMarkdown("a[b]", target!.href)).toBe("[a\\[b\\]](../A%20%231%282%29.md)");
    expect(read).not.toHaveBeenCalled();
  });
  it("prefers a neighbouring file among equal matches, without opening candidates", () => {
    const read = vi.fn();
    const files = Array.from({ length: 12 }, (_, i) => ({
      workspace: { path: "/w", name: "w" },
      node: {
        kind: "markdown" as const,
        name: "README.md",
        relativePath: i + "/README.md",
        path: "/w/" + i + "/README.md",
      },
    }));
    expect(linkFiles({ files, read }, "/w/11/文档.md", "readme")[0]?.href).toBe(
      "README.md",
    );
    expect(read).not.toHaveBeenCalled();
  });
  it("builds stable anchors for duplicate headings outside fences", () => {
    const md = "# Intro\n## 要点\n~~~\n## 要点\n~~~\n## 要点";
    const items = headingLinks(
      { label: "page", path: "/x.md", href: "x.md", detail: "" },
      extractOutline(md),
      "要",
    );
    expect(items.map((x) => x.href)).toEqual(["x.md#要点", "x.md#要点-1"]);
    expect(findMarkdownAnchorPosition(md, "要点-1")).toEqual(md.lastIndexOf("##"));
  });
});
