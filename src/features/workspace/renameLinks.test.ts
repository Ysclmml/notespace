import { expect, it } from "vitest";
import { linkRewriter } from "./renameLinks";
import { applyLinkEdits, matchesLinkEdits } from "./linkEdits";

const root = "/笔记";
const from = root + "/资料";
const to = root + "/新 资料";
const markdown = [from + "/读我.md", from + "/index.md", root + "/同名/读我.md"];
const rewrite = linkRewriter({ from, to, directory: true, markdown });
it("rebases outbound media and inbound links when changing parent", () => {
  const path = from + "/读我.md",
    next = root + "/归 档/读我.md";
  const edit = linkRewriter({ from: path, to: next, directory: false, markdown });
  const text =
    "![示意](./图%201.png) [文](index.md#标题) [自身](读我.md#节) [锚点](#节) [远程](https://a.test)";
  expect(applyLinkEdits(text, edit(path, root, text))).toBe(
    text.replace("./图", "../资料/图").replace("(index", "(../资料/index"),
  );
  const other = "[读](资料/读我.md?x=1#题)";
  expect(applyLinkEdits(other, edit(root + "/主页.md", root, other))).toBe(
    "[读](归%20档/读我.md?x=1#题)",
  );
});
function update(text: string, path = root + "/索引.md") {
  return applyLinkEdits(text, rewrite(path, root, text));
}

it("replaces only real destinations and preserves all surrounding Markdown bytes", () => {
  const text = [
    "\uFEFF# 主题",
    '[带标题](./资料/读我.md?x=1#章节 "标题")',
    "[引用][id]",
    "[id]: <资料/读我.md> '注释'",
    "[![图](资料/a.png)](资料/读我.md#图)",
    "[code](资料/app.ts#L9)",
    "[同名](同名/读我.md)",
  ].join("\r\n\r\n");
  expect(update(text)).toBe(text.replaceAll("资料/", "新%20资料/"));
});
it("leaves lookalikes, anchors, prose, external links, escaped labels, code and math untouched", () => {
  const text = [
    "[跳过](资料库/读我.md)",
    "[页内](#资料)",
    "[远程](https://example.org/资料/读我.md)",
    "[远程](//host/资料/读我.md)",
    "资料/读我.md",
    "\\[示意](资料/读我.md)",
    "`[示意](资料/读我.md)`",
    "$[示意](资料/读我.md)$",
    "~~~mermaid\n[例](资料/读我.md)\n~~~",
    "    [缩进](资料/读我.md)",
    "<!-- [隐藏](资料/读我.md) -->",
  ].join("\n\n");
  expect(update(text)).toBe(text);
});
it("keeps references that move together, rewrites paths that re-enter the old subtree", () => {
  const text =
    "[a](./读我.md) [b](../资料/读我.md) [其他](../同名/读我.md) ![](img/chart.svg)";
  expect(update(text, from + "/index.md")).toBe(text.replace("../资料/读我.md", "读我.md"));
  expect(update("[a](../读我.md) ![](../img/chart.svg)", from + "/深层/说明.md")).toBe(
    "[a](../读我.md) ![](../img/chart.svg)",
  );
});
it("updates root, absolute, file URL, extensionless and encoded destinations", () => {
  const raw =
    "[根](/资料/读我.md) [绝对](/笔记/资料/读我.md) [简写](资料/读我) [编码](%E8%B5%84%E6%96%99/intro.md) [目录](资料) [文件](file:///笔记/资料/读我.md)";
  expect(update(raw)).toBe(
    "[根](/新%20资料/读我.md) [绝对](/笔记/新%20资料/读我.md) [简写](新%20资料/读我.md) [编码](%E6%96%B0%20%E8%B5%84%E6%96%99/intro.md) [目录](新%20资料/index.md) [文件](file:///" +
      encodeURIComponent("笔记") +
      "/" +
      encodeURIComponent("新 资料") +
      "/" +
      encodeURIComponent("读我.md") +
      ")",
  );
});
it("resolves a single target, including explicit self-references and sibling workspaces", () => {
  const source = from + "/读我.md",
    to = from + "/x #1(副本).markdown";
  const rewrite = linkRewriter({ from: source, to, directory: false, markdown });
  const raw = "[自引](读我.md#id) [别处](../同名/读我.md) [本页](#id)";
  expect(applyLinkEdits(raw, rewrite(source, root, raw))).toBe(
    raw.replace("读我.md#", "x%20%231%28副本%29.markdown#"),
  );
  const other = "[跨根](../笔记/资料/读我.md)";
  expect(applyLinkEdits(other, rewrite("/工作/a.md", "/工作", other))).toBe(
    other.replace("读我.md", "x%20%231%28副本%29.markdown"),
  );
});
it("rejects a detached view with matching destinations but different surrounding text", () => {
  const base = "A [a](资料/读我.md) B [b](资料/读我.md) C";
  const edits = rewrite(root + "/入口.md", root, base);
  const next = applyLinkEdits(base, edits);
  expect(matchesLinkEdits(base, next, edits)).toBe(true);
  for (const letter of ["A", "B", "C"]) {
    expect(matchesLinkEdits(base.replace(letter, "X"), next, edits)).toBe(false);
  }
});

it("handles Windows paths and rejects stale offsets", () => {
  const rename = linkRewriter({
    from: "C:\\x\\a.md",
    to: "C:\\x\\b.md",
    directory: false,
    markdown: [],
  });
  const raw = "[A](a.md#B)";
  const edits = rename("C:\\x\\entry.md", "C:\\x", raw);
  expect(applyLinkEdits(raw, edits)).toBe("[A](b.md#B)");
  expect(() => applyLinkEdits("changed", edits)).toThrow();
});
