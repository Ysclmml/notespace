import { describe, expect, it } from "vitest";
import { renderToString } from "katex";
import { normalizeRichPaste } from "./richPaste";

describe("rich paste", () => {
  it("recognizes only explicit Word headings outside cells and PM slices", () => {
    const p = '<p class="MsoHeading2"><em>术语</em></p>';
    expect(
      normalizeRichPaste(
        p + '<p style="mso-outline-level:3">检查</p><p>1. 普通文本</p>',
        false,
      ),
    ).toBe('<h2 data-pm-slice="0 0 []"><em>术语</em></h2><h3>检查</h3><p>1. 普通文本</p>');
    expect(normalizeRichPaste(p, true)).toBeUndefined();
    expect(normalizeRichPaste('<p class="MsoHeading12">A</p>', false)).toBeUndefined();
    expect(
      normalizeRichPaste('<div data-pm-slice="1 1 []">' + p + "</div>", false),
    ).toBeUndefined();
  });
  it("preserves blank div lines in code from contenteditable apps", () => {
    const out = normalizeRichPaste(
      "<pre><div>a</div><div><br></div><div>b</div></pre>",
      false,
    );
    const t = document.createElement("template");
    t.innerHTML = out!;
    expect(t.content.textContent).toBe("a\n\nb");
  });
  it("keeps pasted web images as links, without rewriting internal copies or local paths", () => {
    const image = '<img alt="图" src="https://example.invalid/a.png">';
    expect(normalizeRichPaste(image, false)).toBe(
      '<a href="https://example.invalid/a.png">图</a>',
    );
    expect(
      normalizeRichPaste('<p data-pm-slice="1 1 []">' + image + "</p>", false),
    ).toBeUndefined();
    expect(normalizeRichPaste('<img src="local.png">', false)).toBeUndefined();
  });
  it("restores numbered and nested Office lists without guessing at ordinary text", () => {
    const item = (level: number, marker: string, value: string) =>
      `<p style="mso-list:l0 level${level} lfo1"><span style="mso-list:Ignore">${marker}</span>${value}</p>`;
    const html =
      item(1, "3.", "<b>录入</b>") +
      item(2, "·", "检查") +
      item(1, "4.", "确认") +
      "<p>2026. 年度记录</p>";
    expect(normalizeRichPaste(html, false)).toBe(
      '<ol start="3"><li><b>录入</b><ul><li>检查</li></ul></li><li>确认</li></ol><p>2026. 年度记录</p>',
    );
  });
  it("accepts explicit MathML source and removes copied controls while retaining neighbouring text", () => {
    const html =
      '<p>计算 <math alttext="a+b"><mi>重复内容</mi></math> 完成</p><button>复制</button>';
    expect(normalizeRichPaste(html, false)).toBe(
      '<p>计算 <span data-type="math_inline" data-value="a+b"></span> 完成</p>',
    );
  });
  it("only consumes a single reliable annotation and ignores code and internal math", () => {
    const math = renderToString("a<b");
    const incoming =
      '<span data-type="math_inline" data-value="a&lt;b">' + math + "</span>";
    expect(normalizeRichPaste(incoming, false)).toBeUndefined();
    expect(normalizeRichPaste("<pre>" + math + "</pre>", false)).toBeUndefined();
    expect(
      normalizeRichPaste('<div class="katex">' + math + math + "</div>", false),
    ).toBeNull();
    expect(
      normalizeRichPaste("<table><tr><td>" + math + "</td></tr></table>", false),
    ).toContain("<td>$a&lt;b$</td>");
    expect(
      normalizeRichPaste(math + math, false)?.match(/data-type="math_inline"/g),
    ).toHaveLength(2);
    expect(normalizeRichPaste("<p>普通网页</p>", false)).toBeUndefined();
  });
  it("leaves explicit languages alone and does not accept arbitrary fence contents", () => {
    expect(
      normalizeRichPaste(
        '<pre data-language="ts"><code class="language-js">test</code></pre>',
        false,
      ),
    ).toBeUndefined();
    expect(normalizeRichPaste('<pre data-lang="c++">x</pre>', false)).toContain(
      'data-language="c++"',
    );
    expect(
      normalizeRichPaste('<pre data-lang="js&#10;unsafe">x</pre>', false),
    ).toBeUndefined();
  });
});

it("keeps code line boundaries in highlighted AI answers, including empty lines", () => {
  const wrap = (s: string) => '<pre><code class="language-js">' + s + "</code></pre>";
  const line = (s: string) => '<span class="line">' + s + "</span>";
  const out = normalizeRichPaste(
    wrap(line("a") + line("") + line("b") + "\n" + line("c")),
    false,
  );
  const t = document.createElement("template");
  t.innerHTML = out!;
  expect(t.content.querySelector("code")!.textContent).toBe("a\n\nb\nc");
  t.innerHTML = normalizeRichPaste(wrap(line("a") + "\n\n  " + line("b") + "\n"), false)!;
  expect(t.content.querySelector("code")!.textContent).toBe("a\n\n  b\n");
});
it("splits restarted and unrelated Office numbered lists", () => {
  const item = (n: number, id = 1) =>
    '<p style="mso-list:l0 level1 lfo' +
    id +
    '"><span style="mso-list:Ignore">' +
    n +
    ".</span>课题</p>";
  const out = normalizeRichPaste(item(1) + item(2) + item(1) + item(2, 2), false);
  expect(out?.match(/<ol\b/g)).toHaveLength(3);
  expect(out).toContain('<ol start="2">');
});
