import { expect, it } from "vitest";
import { referenceSpelling } from "./referenceSpelling";

it("retains repeated references, image references and unused definitions without capturing inline neighbours", () => {
  const defs = '[doc]: ./笔记.md "标题"\n[unused]: ./other\n';
  const original = '[甲][doc] [甲](./笔记.md "标题") ![图][doc] [乙][doc]\n\n' + defs;
  const canonical =
    '[甲](./笔记.md "标题") [甲](./笔记.md "标题") ![图](./笔记.md "标题") [乙](./笔记.md "标题")\n';
  const apply = referenceSpelling(original, canonical)!;
  expect(apply("前文\n\n" + canonical)).toBe("前文\n\n" + original);
  expect(apply("前文\n\n" + canonical.replace("笔记", "新"))).toContain(
    '[甲](./新.md "标题") [甲](./笔记.md "标题") ![图][doc] [乙][doc]',
  );
  expect(apply(canonical)).toBe(original);
});
it("keeps untouched links between disjoint replacements and never retargets edited ones", () => {
  const defs = '[a]: ./x(1).md "文档"\n[a]: ./duplicate\n[b]: ./other\n';
  const mark = '[甲](./x(1).md "文档")';
  const row = "> - [甲][a]";
  const before =
    ["旧段落", row, "~~~md\n" + mark + "\n~~~", mark, "旧结尾"].join("\n\n") + "\n";
  const canonical = before.replace("[甲][a]", mark);
  const project = referenceSpelling(before + "\n" + defs, canonical)!;
  const next = canonical.replaceAll("旧", "替换");
  expect(project(next)).toBe(before.replaceAll("旧", "替换") + "\n" + defs);
  expect(project(next.replace("x(1)", "y"))).toBe(next.replace("x(1)", "y") + "\n" + defs);
  expect(project(canonical)).toBe(before + "\n" + defs);
});

it("ignores identical code samples around links, including in long mixed documents", () => {
  const inline = '[x](<a (b).md> "title")';
  const raw = "[x][doc]";
  const body =
    "文".repeat(26000) +
    "\n\n~~~md\n" +
    inline +
    "\n~~~\n\n" +
    raw +
    " " +
    inline +
    " " +
    raw +
    "\n";
  const source = body + '\n[doc]: <a (b).md> "title"\n';
  const canonical = body.replaceAll(raw, inline);
  expect(referenceSpelling(source, canonical)!("改" + canonical)).toBe("改" + source);
});

it("skips examples and footnotes", () => {
  for (const value of ["~~~\n[x]: example\n~~~", "[^x]: test"])
    expect(referenceSpelling(value, "")).toBeUndefined();
});

it.each([23999, 24000, 33112, 126000])(
  "preserves used, unused, duplicate and multiline definitions at %i",
  (size) => {
    const defs =
      '[文档]: ./目标.md "名称"\n[备用]:\n  <./备用 1.md>\n  "多行"\n[文档]: ignored\n';
    const body = "\n\n~~~\n[fake]: ignored\n~~~\n\n[参考][文档] ![图][文档]\n\n";
    const source = body.padStart(size - defs.length, "文") + defs;
    const plain =
      source
        .slice(0, -defs.length)
        .replace(
          "[参考][文档] ![图][文档]",
          '[参考](./目标.md "名称") ![图](./目标.md "名称")',
        )
        .trimEnd() + "\n";
    const apply = referenceSpelling(source, plain)!;
    expect(apply("改" + plain)).toBe("改" + source);
    expect(apply(plain)).toBe(source);
    expect(apply("重做" + plain)).toBe("重做" + source);
  },
);
