import { Schema } from "@milkdown/kit/prose/model";
import { it, expect } from "vitest";
import { highlightRanges } from "./visualHighlights";

const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    text: { group: "inline" },
    paragraph: { group: "block", content: "inline*" },
    heading: { group: "block", content: "inline*" },
  },
});
const h = schema.node("heading", null, schema.text("要点"));
const p = (s: string) => schema.node("paragraph", null, schema.text(s));
const saved = {
  path: "a.md",
  title: "要点",
  anchor: "要点-1",
  selection: { from: 5, to: 7, quote: "原句" },
};
const md = "---\ntitle: 测试\n---\n# 要点\n\n原句\n\n## 要点\n\n";

it("reanchors only within the saved duplicate heading and preserves the navigation identity", () => {
  const doc = schema.node("doc", null, [h, p("原句"), h, p("前面新增原句")]);
  const ranges = highlightRanges(doc, [saved], md + "前面新增原句");
  expect(ranges).toHaveLength(1);
  expect(ranges[0]?.from).toBe(doc.content.size - 3);
  expect(ranges[0]?.spec.mark).toBe(saved);
});

it("does not guess across missing or ambiguous quotes, but preserves a verified exact position", () => {
  const doc = schema.node("doc", null, [h, p("原句"), h, p("原句原句")]);
  expect(highlightRanges(doc, [saved], md + "原句原句")).toHaveLength(0);
  const exact = { ...saved, selection: { from: 13, to: 15, quote: "原句" } };
  expect(highlightRanges(doc, [exact], md + "原句原句")).toHaveLength(1);
  expect(
    highlightRanges(
      schema.node("doc", null, [h, p("原句"), h, p("删除")]),
      [saved],
      md + "删除",
    ),
  ).toHaveLength(0);
});

it("maps a moved selection across paragraph breaks and a formatted heading", () => {
  const doc = schema.node("doc", null, [h, p("新开头原"), p("句尾")]);
  const mark = {
    ...saved,
    anchor: "要点url",
    selection: { from: 80, to: 84, quote: "原\n句" },
  };
  const [range] = highlightRanges(doc, [mark], "## [要点](url)\n\n新开头原\n\n句尾");
  expect([range?.from, range?.to]).toEqual([8, 12]);
});
