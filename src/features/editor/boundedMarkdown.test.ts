import { expect, it } from "vitest";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { boundedMarkdown } from "./boundedMarkdown";

const full = unified().use(remarkParse).use(remarkGfm).use(remarkMath);
const bounded = full().use(boundedMarkdown);
const intro = "开头😀".repeat(3100);
const fence = "```";

it("limits individual parse sizes and retries the whole source for ambiguous boundaries", () => {
  const sizes: number[] = [];
  const instrumented = full()
    .use(function () {
      const parse = this.parser!;
      this.parser = (text, file) => {
        sizes.push(text.length);
        return parse(text, file);
      };
    })
    .use(boundedMarkdown);
  const text = ("## 一\n\n" + intro + "\n\n").repeat(5);
  expect(instrumented.parse(text)).toEqual(full.parse(text));
  expect(sizes.length).toBeGreaterThan(1);
  expect(Math.max(...sizes)).toBeLessThan(13_000);
  const ambiguous = text + fence + "\n" + intro + "\n\n## 围栏内\n" + fence;
  expect(instrumented.parse(ambiguous)).toEqual(full.parse(ambiguous));
  expect(sizes.at(-1)).toBe(ambiguous.length);
});

it.each(["\n", "\r\n"])(
  "keeps the entire source tree and positions with %j lines",
  (eol) => {
    const text = Array.from({ length: 6 }, (_, i) =>
      [
        "## 标题 " + i,
        intro,
        "### 文本",
        "段落 *中文* **mark** _ok_ $x_1$",
        "1. one\n   - two\n   - three",
        "> quote\n> next",
        "|A|B|\n|-|-|\n|1|2|",
        "$$\nx_1 \\times 2\n$$",
        fence + "mermaid\nA --> B\n" + fence,
        "![图](a.png) [链接](b.md) www.example.org",
        "- [x] 一\n- [ ] 二",
      ].join("\n\n"),
    )
      .join("\n\n")
      .replaceAll("\n", eol);
    expect(bounded.parse(text)).toEqual(full.parse(text));
  },
);

it.each([
  "[跳转][doc]\n\n## 新章\n\n[doc]: ./a.md",
  "脚注[^n]\n\n## 新章\n\n[^n]: 内容",
  fence + "js\n\n## 内部\n\n" + fence,
  "$$\n\n## 公式\n\n$$",
  "<!--\n\n## 注释\n\n-->",
  "~~~\n\n## 未闭合",
])("preserves unsplittable blocks and cross-section references %s", (sample) => {
  const text = [intro, "## 二", intro, sample, intro, "## 尾", intro].join("\n\n");
  expect(bounded.parse(text)).toEqual(full.parse(text));
});
