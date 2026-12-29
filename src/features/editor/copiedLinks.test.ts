import { expect, it } from "vitest";
import { markCopiedLinks, rebaseClipboard } from "./copiedLinks";

it("rebases only the latest attributed local Markdown selection and never discloses its source path", () => {
  const source = "/私有目录/资料/文 1.md",
    target = "/私有目录/子/笔记.md";
  const md =
    "![示意](img/a%20b.png) [链接](./细节.md?q=2#要点) [本节](#图) [外部](https://example.org/) [绝对](/a.md) `[代码](./a.md)`";
  const html = markCopiedLinks(source, md);
  expect(html).not.toContain("私有目录");
  expect(rebaseClipboard(md, html, target)).toBe(
    "![示意](../资料/img/a%20b.png) [链接](../资料/细节.md?q=2#要点) [本节](../资料/文%201.md#图) [外部](https://example.org/) [绝对](/a.md) `[代码](./a.md)`",
  );
  expect(rebaseClipboard(md, html, "untitled://1")).toBe(md);
  expect(rebaseClipboard(md + "!", html, target)).toBeUndefined();
  expect(rebaseClipboard(md, "", target)).toBeUndefined();
  markCopiedLinks("/其他.md", md);
  expect(rebaseClipboard(md, html, target)).toBeUndefined();
});
it("preserves definitions, line endings, invalid escapes and cross-volume paths", () => {
  const md = "[资料][1]\r\n\r\n[1]: <a b.md> '题'\r\n\r\n[保持](a%xx.png)\r\n";
  expect(rebaseClipboard(md, markCopiedLinks("C:/src/doc.md", md), "D:/dest/doc.md")).toBe(
    md.replace("a b.md", "file:///C:/src/a%20b.md"),
  );
});
