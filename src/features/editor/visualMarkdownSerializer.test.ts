import { Schema, type Node } from "@milkdown/kit/prose/model";
import { expect, it, vi } from "vitest";
import * as literals from "./literalMarkdown";
import { sourceParagraphChange } from "./sourceParagraphChange";
import { VisualMarkdownSerializer } from "./visualMarkdownSerializer";

const schema = new Schema({
  nodes: {
    doc: { content: "paragraph+" },
    paragraph: { content: "inline*" },
    image: { inline: true, group: "inline", attrs: { src: {}, alt: {} } },
    text: { group: "inline" },
  },
});
const paragraph = (text: string) => schema.node("paragraph", null, schema.text(text));
const render = (doc: Node) =>
  doc.content.content.map((n) => n.textContent).join("\n\n") + "\n";

it("checks empty paragraphs against the live view even in an unchanged part", () => {
  const cache = new VisualMarkdownSerializer();
  const blocks = Array.from({ length: 256 }, (_, i) => paragraph("内容" + i));
  blocks[11] = schema.node("paragraph");
  let label = "起始";
  const stringify = (doc: Node) =>
    doc.content.content.map((node) => node.textContent || label).join("\n\n") + "\n";
  expect(cache.serialize(schema.node("doc", null, blocks), stringify)).toContain("起始");
  label = "末尾";
  blocks[220] = paragraph("同长度修改");
  const next = schema.node("doc", null, blocks);
  expect(cache.serialize(next, stringify)).toBe(stringify(next));
});

it("only stringifies the changed range after editing or inserting near the start", () => {
  const cache = new VisualMarkdownSerializer();
  const stringify = vi.fn(render);
  const blocks = Array.from({ length: 1024 }, (_, i) => paragraph("**" + i));
  const check = () => {
    stringify.mockClear();
    const doc = schema.node("doc", null, blocks);
    expect(cache.serialize(doc, stringify)).toBe(render(doc));
    return stringify.mock.calls.reduce((count, [part]) => count + part.childCount, 0);
  };
  expect(check()).toBe(1024);
  expect(check()).toBe(0);
  blocks[0] = paragraph("修改");
  expect(check()).toBeLessThan(100);
  blocks.splice(1, 0, paragraph("新增"));
  expect(check()).toBeLessThan(100);
  blocks.splice(1, 1);
  expect(check()).toBeLessThan(100);
  cache.clear();
  expect(check()).toBe(1023);
});

it("keeps isolated escapes from invalidating the surrounding literal blocks", () => {
  const cache = new VisualMarkdownSerializer();
  const stringify = vi.fn(render);
  const blocks = Array.from({ length: 256 }, (_, i) =>
    paragraph(i % 26 ? "普通" : "_转义_"),
  );
  const doc = schema.node("doc", null, blocks);
  expect(cache.serialize(doc, stringify)).toBe(render(doc));
  expect(stringify.mock.calls.flatMap(([d]) => d.content.content)).toEqual(
    blocks.filter((block) => block.textContent === "_转义_"),
  );
});

it("reuses prepared literal parts and defers unsupported content to the real edit", () => {
  const cache = new VisualMarkdownSerializer();
  const blocks = Array.from({ length: 192 }, (_, i) => paragraph("正文" + i));
  blocks[65] = paragraph("_转义_");
  const doc = schema.node("doc", null, blocks);
  const stringify = vi.fn(render);
  const literal = vi.spyOn(literals, "literalMarkdown");
  try {
    expect(Array.from(cache.prepare(doc))).toHaveLength(3);
    expect(literal.mock.calls.every(([, fallback]) => !fallback)).toBe(true);
    literal.mockClear();
    expect(cache.serialize(doc, stringify)).toBe(render(doc));
    expect(literal).toHaveBeenCalledTimes(1);
    expect(stringify).toHaveBeenCalledTimes(1);
    expect(stringify.mock.calls[0]?.[0].textContent).toBe("_转义_");
  } finally {
    literal.mockRestore();
  }
});

it("resumes interrupted work once, including unsupported slices, until a real edit", () => {
  const cache = new VisualMarkdownSerializer();
  const blocks = Array.from({ length: 199 }, (_, i) => paragraph("正文" + i));
  blocks[69] = paragraph("_转义_");
  const doc = schema.node("doc", null, blocks);
  const first = cache.prepare(doc);
  expect(first.next().done).toBe(false);
  expect(Array.from(cache.prepare(doc))).toHaveLength(3);
  expect(first.next().done).toBe(true);
  expect(Array.from(cache.prepare(doc))).toHaveLength(0);
  expect(cache.serialize(doc, render)).toBe(render(doc));
  expect(Array.from(cache.prepare(doc))).toHaveLength(0);

  cache.clear();
  const stale = cache.prepare(doc);
  stale.next();
  blocks[0] = paragraph("替换");
  const next = schema.node("doc", null, blocks);
  expect(Array.from(cache.prepare(next))).toHaveLength(4);
  expect(stale.next().done).toBe(true);
  expect(cache.serialize(next, render)).toBe(render(next));
});

it("visits a short final part even after a delayed split or a moved boundary", () => {
  const cache = new VisualMarkdownSerializer();
  const blocks = Array.from({ length: 136 }, (_, i) => paragraph("段落" + i));
  for (let i = 63; i < 70; i++) blocks[i] = paragraph("延后 ");
  for (const size of [136, 135, 134, 133, 128]) {
    const doc = schema.node("doc", null, blocks.slice(0, size));
    expect(cache.serialize(doc, render)).toBe(render(doc));
  }
});

it("reuses prepared slices beyond images and delayed boundaries without changing output", () => {
  const blocks = Array.from({ length: 330 }, (_, i) => paragraph("正文" + i));
  const lines = blocks.map((block) => block.textContent);
  for (const i of [63, 192, 256]) {
    lines[i] = "![图](a.png)";
    blocks[i] = schema.node(
      "paragraph",
      null,
      schema.node("image", { alt: "图", src: "a.png" }),
    );
  }
  blocks[127] = paragraph("延后 ");
  lines[127] = "延后 ";
  const cache = new VisualMarkdownSerializer();
  const doc = schema.node("doc", null, blocks);
  const literal = vi.spyOn(literals, "literalMarkdown");
  try {
    expect(Array.from(cache.prepare(doc))).toHaveLength(6);
    expect(literal.mock.calls.map(([slice]) => slice.length)).toEqual([
      64, 65, 64, 64, 64, 9,
    ]);
    literal.mockClear();
    expect(cache.serialize(doc, render)).toBe(lines.join("\n\n") + "\n");
    expect(literal).toHaveBeenCalledTimes(1);
    blocks[220] = paragraph("修改");
    lines[220] = "修改";
    expect(cache.serialize(schema.node("doc", null, blocks), render)).toBe(
      lines.join("\n\n") + "\n",
    );
    expect(literal).toHaveBeenCalledTimes(2);
  } finally {
    literal.mockRestore();
  }
});

it("stops preparing on a real edit or reset and never reuses an obsolete paragraph", () => {
  const cache = new VisualMarkdownSerializer();
  const blocks = Array.from({ length: 256 }, (_, i) => paragraph("原文" + i));
  const doc = schema.node("doc", null, blocks);
  const preparing = cache.prepare(doc);
  expect(preparing.next().done).toBe(false);
  blocks[3] = paragraph("中文[[");
  const changed = schema.node("doc", null, blocks);
  expect(cache.serialize(changed, render)).toBe(render(changed));
  expect(preparing.next().done).toBe(true);
  cache.clear();
  const retry = cache.prepare(doc);
  retry.next();
  cache.clear();
  expect(retry.next().done).toBe(true);
  expect(cache.serialize(doc, render)).toBe(render(doc));
});

it("does not drop prepared slices when their last immutable node is shared", () => {
  const cache = new VisualMarkdownSerializer();
  const blocks = Array.from({ length: 192 }, (_, i) => paragraph("正文" + i));
  blocks[127] = blocks[63]!;
  const doc = schema.node("doc", null, blocks);
  expect(Array.from(cache.prepare(doc))).toHaveLength(3);
  expect(cache.serialize(doc, render)).toBe(render(doc));
});

it("uses the full document if the serializer does not return the expected separator", () => {
  const cache = new VisualMarkdownSerializer();
  const doc = schema.node("doc", null, Array(130).fill(paragraph("_重复_")));
  const stringify = (part: Node) => render(part).trimEnd();
  expect(cache.serialize(doc, stringify)).toBe(stringify(doc));
});

it("only maps a change inside a verified standalone literal paragraph", () => {
  const doc = schema.node("doc", null, [paragraph("甲乙"), paragraph("甲乙")]);
  const before = "甲乙\n\n甲乙\n";
  expect(sourceParagraphChange(doc, before, "甲乙\n\n甲改乙\n")).toEqual({
    from: 6,
    to: 6,
    insert: "改",
  });
  for (const line of [
    "",
    "## 标题",
    "甲\n\n乙",
    "[链接](a)",
    "1. 新",
    " 甲",
    "**甲**",
    "$x$",
    "表|格",
    "甲 ",
  ]) {
    expect(sourceParagraphChange(doc, before, "甲乙\n\n" + line + "\n")).toBeUndefined();
  }
  for (const prefix of ["甲乙\n", "甲乙\n\n\n", "## 标题\n\n", "> 甲乙\n\n", "开始\n\n"]) {
    expect(sourceParagraphChange(doc, prefix + "甲乙", prefix + "甲改乙")).toBeUndefined();
  }
});
