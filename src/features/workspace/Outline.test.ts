import { act, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";

import { AppSettingsProvider } from "../../app/settings";
import { followOutline, lastHeading, visibleHeadingIndex } from "./outlineFollow";
import { Outline } from "./Outline";
import {
  extractOutline,
  findMarkdownAnchorPosition,
  markdownHeadingSlug,
  projectOutline,
} from "./outlineModel";

describe("outline extraction", () => {
  it("keeps the context path but targets the first matching heading by keyboard", () => {
    const navigate = vi.fn();
    const { container } = render(
      createElement(Outline, {
        markdown: "# 项目\n\n## 工位\n\n##### 扭矩判定\n\n## 终检",
        onNavigate: navigate,
      }),
    );
    const field = screen.getByRole("searchbox");
    fireEvent.change(field, { target: { value: " 判定 " } });
    expect(screen.getByRole("status")).toHaveTextContent("1");
    expect(container.querySelectorAll("mark")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "工位" })).toBeVisible();
    fireEvent.keyDown(field, { key: "Enter", isComposing: true });
    fireEvent.keyDown(field, { key: "ArrowDown" });
    expect(screen.getByRole("button", { name: "扭矩判定" })).toHaveFocus();
    expect(navigate).not.toHaveBeenCalled();
    fireEvent.keyDown(field, { key: "Enter" });
    expect(navigate).toHaveBeenCalledWith(
      expect.objectContaining({ title: "扭矩判定" }),
      2,
    );
  });

  it("samples a bookmark once at the current duplicate heading without subscribing or moving the page", () => {
    const host = document.createElement("div");
    host.innerHTML =
      '<div class="visual-markdown-editor"><div class="ProseMirror"><h1>文档</h1><h2>要点</h2><h2>要点</h2><h2>下节</h2></div></div>';
    const scroller = host.firstElementChild!;
    Object.defineProperties(scroller, {
      clientHeight: { value: 400 },
      scrollHeight: { value: 2000 },
    });
    scroller.scrollTop = 500;
    const listen = vi.spyOn(scroller, "addEventListener");
    for (const [i, el] of [...host.querySelectorAll("h1,h2")].entries())
      vi.spyOn(el, "getBoundingClientRect").mockReturnValue(
        new DOMRect(0, i * 240 - 500, 600, 32),
      );
    const items = extractOutline("# 文档\n## 要点\n## 要点\n## 下节");
    expect(visibleHeadingIndex(host, items)).toBe(2);
    expect(visibleHeadingIndex(host, [])).toBe(-1);
    expect(scroller.scrollTop).toBe(500);
    expect(listen).not.toHaveBeenCalled();
  });
  it("ignores a parked visual viewport while the source editor mounts", () => {
    const host = document.createElement("div");
    host.innerHTML =
      '<div class="markdown-editor__surface-slot" hidden></div><div data-parked-visual aria-hidden="true" class="markdown-editor__surface-slot"><div class="visual-markdown-editor"><div class="ProseMirror"><h1>A</h1></div></div></div>';
    const hidden = host.querySelector(".visual-markdown-editor")!;
    const listen = vi.spyOn(hidden, "addEventListener");
    const items = extractOutline("# A");
    const dispose = followOutline(host, items, vi.fn());
    expect(visibleHeadingIndex(host, items)).toBe(-1);
    expect(listen).not.toHaveBeenCalled();
    dispose();
  });

  it("keeps offsets across empty lines, indented fences, math and tables", () => {
    const lines = [
      "首段",
      "",
      "---",
      "  ~~~md",
      "# 示例",
      "",
      "   ~~~",
      " $$",
      "## 公式内",
      "",
      "$$",
      "| 表格 |",
      "---",
      "  ## 末节",
    ];
    const text = lines.join("\n");
    expect(extractOutline(text)).toEqual([
      { title: "末节", line: lines.length, level: 2, from: text.indexOf("  ## 末节") },
    ]);
  });

  it("uses the original heading positions, excluding YAML and fenced underlines", () => {
    const text =
      "---\ntitle: yaml\n# skip\n---\n\n主标题\n===\n\n正文\n\n子标题\n---\n\n~~~\n示例\n---\n~~~";
    expect(extractOutline(text)).toEqual([
      { title: "主标题", line: 6, level: 1, from: text.indexOf("主标题") },
      { title: "子标题", line: 11, level: 2, from: text.indexOf("子标题") },
    ]);
    expect(findMarkdownAnchorPosition(text, "#子标题")).toBe(text.indexOf("子标题"));
  });
  it("follows a delayed visual mount without moving or focusing the document and stops on cleanup", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const highlight = vi.fn();
    const dispose = followOutline(host, extractOutline("# A\n## B\n## C"), highlight);
    try {
      host.innerHTML =
        '<div class="visual-markdown-editor"><div class="ProseMirror"><h1>Intro</h1><h1>A</h1><h2>B</h2><h2>C</h2></div></div>';
      const scroller = host.firstElementChild!;
      Object.defineProperties(scroller, {
        clientHeight: { value: 400 },
        scrollHeight: { value: 2000 },
      });
      scroller.scrollTop = 500;
      const focus = document.activeElement;
      const heading = host.querySelector("h2")!;
      for (const [i, el] of [...host.querySelectorAll("h1,h2")].entries())
        vi.spyOn(el, "getBoundingClientRect").mockReturnValue({
          top: i * 200 - 350,
        } as DOMRect);
      await Promise.resolve();
      await new Promise((resolve) => requestAnimationFrame(resolve));
      expect(highlight).toHaveBeenLastCalledWith(1);
      expect(scroller.scrollTop).toBe(500);
      expect(document.activeElement).toBe(focus);
      vi.spyOn(heading, "getBoundingClientRect").mockReturnValue({ top: 300 } as DOMRect);
      scroller.dispatchEvent(new Event("scroll"));
      scroller.dispatchEvent(new Event("scroll"));
      await new Promise((resolve) => requestAnimationFrame(resolve));
      expect(highlight).toHaveBeenLastCalledWith(0);
      expect(highlight).toHaveBeenCalledTimes(2);
      dispose();
      scroller.dispatchEvent(new Event("scroll"));
      await new Promise((resolve) => requestAnimationFrame(resolve));
      expect(highlight).toHaveBeenCalledTimes(2);
    } finally {
      dispose();
      host.remove();
    }
  });
  it("samples a long outline once per interval and cancels a queued follow on unmount", () => {
    vi.useFakeTimers();
    const host = document.createElement("div");
    document.body.append(host);
    const headings = Array.from({ length: 420 }, (_, i) => String(i));
    host.innerHTML =
      '<div class="visual-markdown-editor"><div class="ProseMirror">' +
      headings.map((h) => "<h2>" + h + "</h2>").join("") +
      "</div></div>";
    const scroller = host.firstElementChild!;
    Object.defineProperties(scroller, {
      clientHeight: { value: 500 },
      scrollHeight: { value: 42000 },
    });
    const geometry = vi.fn(
      (i: number) => ({ top: i * 100 - scroller.scrollTop }) as DOMRect,
    );
    host
      .querySelectorAll("h2")
      .forEach((h, i) =>
        vi.spyOn(h, "getBoundingClientRect").mockImplementation(() => geometry(i)),
      );
    const mark = vi.fn();
    const dispose = followOutline(
      host,
      extractOutline(headings.map((h) => "## " + h).join("\n")),
      mark,
    );
    try {
      vi.advanceTimersByTime(18);
      expect(mark).toHaveBeenLastCalledWith(0);
      geometry.mockClear();
      for (let n = 1; n <= 50; n++) {
        scroller.scrollTop = 400 * n;
        scroller.dispatchEvent(new Event("scroll"));
        vi.advanceTimersByTime(1);
      }
      expect(geometry).not.toHaveBeenCalled();
      vi.advanceTimersByTime(80);
      expect(mark.mock.calls).toEqual([[0], [200]]);
      expect(geometry.mock.calls.length).toBeLessThan(14);
      expect(scroller.scrollTop).toBe(20000);
      geometry.mockClear();
      // A continuous fling spans several sampling intervals.
      for (let n = 1; n <= 36; n++) {
        scroller.scrollTop += 350;
        scroller.dispatchEvent(new Event("scroll"));
        vi.advanceTimersByTime(16);
      }
      expect(geometry).not.toHaveBeenCalled();
      expect(mark).toHaveBeenCalledTimes(2);
      vi.advanceTimersByTime(200);
      expect(mark).toHaveBeenLastCalledWith(326);
      expect(scroller.scrollTop).toBe(32600);
      // Slow reading still follows while events are arriving.
      for (let n = 1; n <= 8; n++) {
        scroller.scrollTop += 20;
        scroller.dispatchEvent(new Event("scroll"));
        vi.advanceTimersByTime(18);
      }
      expect(mark.mock.calls.at(-1)![0]).toBeGreaterThan(326);
      const count = mark.mock.calls.length;
      scroller.scrollTop = 0;
      scroller.dispatchEvent(new Event("scroll"));
      dispose();
      vi.advanceTimersByTime(200);
      expect(mark).toHaveBeenCalledTimes(count);

      // A restored deep position before the first sample produces no scroll event.
      mark.mockClear();
      scroller.scrollTop = 21000;
      const stop = followOutline(
        host,
        extractOutline(headings.map((h) => "## " + h).join("\n")),
        mark,
      );
      try {
        vi.advanceTimersByTime(18);
        expect(mark).not.toHaveBeenCalled();
        vi.advanceTimersByTime(110);
        expect(mark.mock.calls).toEqual([[210]]);
        expect(scroller.scrollTop).toBe(21000);
      } finally {
        stop();
      }
    } finally {
      dispose();
      host.remove();
      vi.useRealTimers();
    }
  });

  it("keeps mixed line endings and Setext positions without treating ordinary lines as headings", () => {
    const prefix = "段落\r\n   \r\n  ===\r\n# 已有\r\n---\n$$\nx\n---\n\t$$\n";
    const doc = prefix + "📝 标题\r\n   ===\t\r\n下一节\n-";
    expect(extractOutline(doc)).toEqual([
      { title: "已有", from: prefix.indexOf("#"), level: 1, line: 4 },
      { title: "📝 标题", from: prefix.length, level: 1, line: 10 },
      { title: "下一节", from: doc.indexOf("下一节"), level: 2, line: 12 },
    ]);
  });

  it("does not enumerate visual headings to identify the end of the document", () => {
    const host = document.createElement("div");
    host.innerHTML =
      '<div class="visual-markdown-editor"><div class="ProseMirror"><h1>A</h1><h2>B</h2></div></div>';
    const box = host.firstElementChild!;
    const query = vi.spyOn(box.firstElementChild!, "querySelectorAll");
    Object.defineProperties(box, {
      scrollHeight: { value: 10000 },
      clientHeight: { value: 500 },
    });
    box.scrollTop = 9500;
    const items = extractOutline("# A\n## B");
    expect(visibleHeadingIndex(host, items)).toBe(1);
    expect(query).not.toHaveBeenCalled();
    box.scrollTop = 3500;
    visibleHeadingIndex(host, items);
    expect(query).toHaveBeenCalledTimes(1);
  });
  it("reuses headings only for safe prose edits and matches fresh extraction after structural edits", () => {
    const intro = "---\r\ntitle: Note\r\n---\r\n# Intro\n" + "正文\n".repeat(6000);
    const suffix = "\r\n\r\n## Next\r\ncode\r\n---";
    const before = intro + "测试abc" + suffix;
    const previous = projectOutline(before);
    const changed = projectOutline(intro + "测试xyz" + suffix, previous);
    expect(changed.rows).toBe(previous.rows);
    const shifted = projectOutline(intro + "测试xyz更多" + suffix, changed);
    expect(shifted.rows).toBe(previous.rows);
    expect(shifted.resolve()).toEqual(extractOutline(shifted.markdown));
    for (const value of ["**加粗**abc", "新开头", "[笔记](a.md)", "_强调_"]) {
      const next = projectOutline(intro + value + suffix, previous);
      expect(next.rows).toBe(previous.rows);
      expect(next.resolve()).toEqual(extractOutline(next.markdown));
    }
    for (const value of [
      "测试",
      "测试[[细节",
      "测试📝\n\n## 标题",
      "测试\n---",
      "---",
      "   ---",
      "===",
      "",
      "# New",
      "~~~",
      "$$",
      "测试x" + suffix + "\n# Tail",
    ]) {
      const next = intro + value + suffix;
      expect(projectOutline(next, previous).resolve()).toEqual(extractOutline(next));
    }
    for (const [a, b] of [
      ["code", "changed"],
      ["title: Note", "title"],
      ["# Intro", "# Intro 2"],
      ["code\r\n---", "code\r\n"],
    ]) {
      const next = before.replace(a!, b!);
      expect(projectOutline(next, previous).resolve()).toEqual(extractOutline(next));
    }
    expect(projectOutline(before + "\n# End", previous).resolve()).toEqual(
      extractOutline(before + "\n# End"),
    );
  });

  it("follows an unmounted heading and restores its highlight after filtering without moving the editor", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    host.innerHTML =
      '<div class="visual-markdown-editor"><div class="ProseMirror"><h2>0</h2></div></div>';
    const scroller = host.firstElementChild!;
    Object.defineProperties(scroller, {
      clientHeight: { value: 400 },
      scrollHeight: { value: 42000 },
    });
    scroller.scrollTop = 41600;
    const onNavigate = vi.fn();
    const { unmount } = render(
      createElement(Outline, {
        markdown: Array.from({ length: 2521 }, (_, i) => "## 章节" + i).join("\n"),
        host: { current: host },
        onNavigate,
      }),
    );
    try {
      const list = screen.getByRole("list");
      Object.defineProperty(list, "clientHeight", { value: 600 });
      expect(list.querySelectorAll(".outline__row").length).toBeLessThan(130);
      expect(screen.queryByText("章节2520")).toBeNull();
      await act(
        () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
      );
      expect(list.scrollTop).toBeGreaterThan(74000);
      fireEvent.scroll(list);
      const current = () => list.querySelector('[aria-current="location"]');
      expect(current()).toHaveTextContent("章节2520");
      expect(current()?.closest(".outline__page")?.childElementCount).toBe(1);
      expect(current()?.parentElement).toHaveAttribute("aria-posinset", "2521");
      expect(current()?.parentElement).toHaveAttribute("aria-setsize", "2521");
      fireEvent.change(screen.getByRole("searchbox"), { target: { value: "章节1041" } });
      expect(current()).toBeNull();
      fireEvent.click(screen.getByText(/显示当前/));
      fireEvent.scroll(list);
      expect(current()).toHaveTextContent("章节2520");
      expect(scroller.scrollTop).toBe(41600);
      expect(onNavigate).not.toHaveBeenCalled();
    } finally {
      unmount();
      host.remove();
    }
  });

  it("retains focused controls across a manual jump and uses full-document anchors and offsets", () => {
    const onNavigate = vi.fn(),
      onCopySection = vi.fn(),
      onMark = vi.fn();
    const text = Array.from({ length: 401 }, (_, i) => "## Test\n" + i).join("\n");
    const outline = (prefix: string) =>
      createElement(Outline, {
        markdown: prefix + "\n" + text,
        path: "/test.md",
        onNavigate,
        onCopySection,
        onMark,
      });
    const { rerender } = render(outline(""), { wrapper: AppSettingsProvider });
    const list = screen.getByRole("list");
    const start = list.querySelectorAll<HTMLButtonElement>(".outline__item")[31]!;
    act(() => start.focus());
    list.scrollTop = 11500;
    fireEvent.scroll(list);
    expect(start).toHaveFocus();
    expect(list.querySelector('[aria-posinset="33"]')).toBeInTheDocument();
    act(() => start.blur());
    expect(start.isConnected).toBe(false);
    rerender(outline("新增内容"));
    const end = list.querySelector('[aria-posinset="401"]')!;
    fireEvent.click(end.querySelector(".outline__item")!);
    expect(onNavigate).toHaveBeenCalledWith(
      expect.objectContaining({ from: "新增内容\n".length + text.lastIndexOf("##") }),
      400,
    );
    fireEvent.click(end.querySelector('[aria-label^="章节书签"]')!);
    expect(onMark).toHaveBeenCalledWith(expect.objectContaining({ anchor: "test-400" }));
    fireEvent.click(end.querySelector('[aria-label^="章节操作"]')!);
    fireEvent.click(screen.getByRole("menuitem", { name: "复制本节 Markdown" }));
    expect(onCopySection).toHaveBeenCalledWith("## Test\n400");
  });

  it("does not focus a sibling with Right when filtering hides every child", () => {
    const onNavigate = vi.fn();
    render(
      createElement(Outline, {
        markdown: "# 项目\n## 验收一\n### 范围\n## 验收二",
        onNavigate,
      }),
    );
    const input = screen.getByRole("searchbox");
    fireEvent.change(input, { target: { value: "验收" } });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    const first = document.activeElement!;
    expect(first).toHaveTextContent("验收一");
    expect(screen.queryByRole("button", { name: "折叠 · 验收一" })).toBeNull();
    fireEvent.keyDown(first, { key: "ArrowRight" });
    expect(first).toHaveFocus();
    fireEvent.keyDown(first, { key: "ArrowDown" });
    expect(document.activeElement).toHaveTextContent("验收二");
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it("filters with parents, restores folds and only navigates explicitly", () => {
    const onNavigate = vi.fn();
    render(
      createElement(Outline, {
        markdown: "# Root\n## Branch\n### 细节\n## Other",
        onNavigate,
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "折叠 · Root" }));
    expect(screen.queryByText("细节")).toBeNull();
    const input = screen.getByRole("searchbox");
    fireEvent.change(input, { target: { value: "细节" } });
    expect(screen.getByText("Branch")).toBeVisible();
    expect(screen.getByText("细节")).toBeVisible();
    expect(screen.queryByText("Other")).toBeNull();
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    expect(onNavigate).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onNavigate).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ line: 3 }),
      2,
    );
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByText("细节")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "展开 · Root" }));
    expect(screen.getByText("Other")).toBeVisible();
    expect(onNavigate).toHaveBeenCalledTimes(1);
  });

  it("locates a section with logarithmic geometry reads", () => {
    const before = vi.fn((index: number) => index <= 4077);
    expect(lastHeading(10000, before)).toBe(4077);
    expect(before.mock.calls.length).toBeLessThanOrEqual(14);
    expect(lastHeading(10, () => false)).toBe(0);
    expect(lastHeading(10, () => true)).toBe(9);
  });
  it("collects ATX headings and ignores fenced examples", () => {
    expect(extractOutline("# A\n\n## B\n```md\n# hidden\n```\n### C")).toEqual([
      { from: 0, level: 1, title: "A", line: 1 },
      { from: 5, level: 2, title: "B", line: 3 },
      { from: 29, level: 3, title: "C", line: 7 },
    ]);
  });

  it("uses the latest offsets and section text even when the outline rows are unchanged", () => {
    const onNavigate = vi.fn(),
      onCopySection = vi.fn();
    const outline = (markdown: string) =>
      createElement(Outline, { markdown, onNavigate, onCopySection });
    const { rerender } = render(outline("短\n\n## B\n旧"), {
      wrapper: AppSettingsProvider,
    });
    const row = screen.getByRole("button", { name: "B" });
    const latest = "更长的内容\n\n## B\n新";
    rerender(outline(latest));
    expect(screen.getByRole("button", { name: "B" })).toBe(row);
    fireEvent.click(row);
    expect(onNavigate).toHaveBeenCalledWith(
      expect.objectContaining({ from: latest.indexOf("##") }),
      0,
    );
    fireEvent.click(screen.getByRole("button", { name: "章节操作 · B" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "复制本节 Markdown" }));
    expect(onCopySection).toHaveBeenCalledWith("## B\n新");
  });

  it("reports the source position when a heading is selected", () => {
    const onNavigate = vi.fn();
    render(createElement(Outline, { markdown: "# A\n\n## B", onNavigate }));

    fireEvent.click(screen.getByRole("button", { name: "B" }));

    expect(onNavigate).toHaveBeenCalledWith(
      {
        from: 5,
        level: 2,
        line: 3,
        title: "B",
      },
      1,
    );
  });

  it("copies original Markdown with nested examples, formulas and children without navigating", () => {
    const section = [
      "## C#",
      "````markdown",
      "```js",
      "# in code",
      "```",
      "# still code",
      "````",
      "$$",
      "# in math",
      "$$",
      "### 子节",
      "$x^2$",
      "",
    ].join("\r\n");
    const markdown = "# First\r\n" + section + "## Next\nend";
    const onCopySection = vi.fn(),
      onNavigate = vi.fn();
    render(createElement(Outline, { markdown, onCopySection, onNavigate }), {
      wrapper: AppSettingsProvider,
    });
    expect(extractOutline(markdown).map((item) => item.title)).toEqual([
      "First",
      "C#",
      "子节",
      "Next",
    ]);
    fireEvent.click(screen.getByRole("button", { name: "章节操作 · C#" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "复制本节 Markdown" }));
    expect(onCopySection).toHaveBeenCalledWith(section);
    fireEvent.click(screen.getByRole("button", { name: "章节操作 · Next" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "复制本节 Markdown" }));
    expect(onCopySection).toHaveBeenLastCalledWith("## Next\nend");
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it("resolves encoded anchors and duplicate heading slugs", () => {
    const markdown = "# 阅读导航\n\n## 状态与异常\n\n## 状态与异常\n";

    expect(markdownHeadingSlug("状态与异常！")).toBe("状态与异常");
    expect(
      findMarkdownAnchorPosition(
        markdown,
        "#%E7%8A%B6%E6%80%81%E4%B8%8E%E5%BC%82%E5%B8%B8",
      ),
    ).toBe(8);
    expect(findMarkdownAnchorPosition(markdown, "状态与异常-1")).toBe(18);
  });
});
