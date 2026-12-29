import { describe, it, expect } from "vitest";
import { compareLines } from "./compare";
import { frontMatter } from "../editor/frontMatter";
describe("protect external text", () => {
  it("keeps line numbers on either side after insertions", () => {
    expect(compareLines("x\nsame\ny\nz", "a\nb\nsame\nz").changes).toEqual([
      { kind: "disk", line: 1, text: "x" },
      { kind: "draft", line: 1, text: "a" },
      { kind: "draft", line: 2, text: "b" },
      { kind: "disk", line: 3, text: "y" },
    ]);
    expect(compareLines("x", "x").changes).toEqual([]);
    expect(compareLines("x\n".repeat(5000), "y\n".repeat(5000)).truncated).toBe(true);
  });
  it("distinguishes a header from separators and incomplete headers", () => {
    expect(frontMatter("---\n正文\n---\n")).toBe("");
    expect(frontMatter("---\ntitle: hey\n")).toBe("");
    expect(frontMatter("---\ntitle: hey\n...\n\n正文")).toBe("---\ntitle: hey\n...\n\n");
  });
});
