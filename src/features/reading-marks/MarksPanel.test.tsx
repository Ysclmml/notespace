import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { MarksPanel } from "./MarksPanel";

it("groups by full path and keeps original text available after the source changes", () => {
  const mark = {
    path: "/w/a.md",
    title: "A",
    anchor: "a",
    selection: { from: 4, to: 6, quote: "原文" },
  };
  const other = { path: "/z/a.md", title: "B", anchor: "b" };
  const copy = vi.fn(),
    noop = vi.fn();
  render(
    <MarksPanel
      zh
      currentPath={mark.path}
      stale={mark}
      marks={[mark, other, { ...mark, selection: undefined }]}
      onToggle={noop}
      onCopyText={copy}
      onCopy={noop}
      onNavigate={noop}
      onExcerpt={noop}
    />,
  );
  expect(screen.getByRole("heading", { name: "章节" })).toBeVisible();
  expect(screen.getByRole("heading", { name: "划线" })).toBeVisible();
  expect(screen.queryByText("B")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "切换到全部文档" }));
  expect(screen.getAllByRole("heading")).toHaveLength(2);
  expect(screen.getByText("w")).toBeVisible();
  expect(screen.getByText("z")).toBeVisible();
  expect(screen.getByRole("button", { name: "原文" })).toHaveAccessibleDescription("划线");
  expect(screen.getByRole("button", { name: "B" })).toHaveAccessibleDescription("章节");
  fireEvent.click(screen.getByRole("button", { name: "筛选与回顾" }));
  fireEvent.change(screen.getByLabelText("筛选书签和划线"), { target: { value: "原文" } });
  expect(screen.getByText("w")).toBeVisible();
  expect(screen.queryByText("z")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "筛选与回顾" }));
  expect(screen.getByText("B")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "切换到当前文档" }));
  expect(screen.getByText("原文已变化")).toBeVisible();
  fireEvent.click(screen.getByText("复制原文"));
  expect(copy).toHaveBeenCalledWith("原文");
  expect(noop).not.toHaveBeenCalled();
});

it("highlights a filtered quote and its chapter without navigating during composition", () => {
  const noop = vi.fn();
  const mark = {
    title: "扭矩判定",
    path: "/a/拧紧.md",
    anchor: "扭矩判定",
    selection: { from: 3, to: 9, quote: "实际扭矩值" },
  };
  render(
    <MarksPanel
      zh
      marks={[mark]}
      onToggle={noop}
      onNavigate={noop}
      onCopy={noop}
      onExcerpt={noop}
    />,
  );
  fireEvent.click(screen.getByLabelText("筛选与回顾"));
  const input = screen.getByLabelText("筛选书签和划线");
  fireEvent.change(input, { target: { value: "扭矩" } });
  expect(document.querySelectorAll(".reading-mark__title mark")).toHaveLength(2);
  fireEvent.keyDown(input, { key: "Escape", isComposing: true });
  expect(input).toHaveValue("扭矩");
  fireEvent.keyDown(input, { key: "ArrowDown" });
  expect(document.querySelector(".reading-mark__title")).toHaveFocus();
  expect(noop).not.toHaveBeenCalled();
  fireEvent.keyDown(input, { key: "Escape" });
  expect(input).toHaveValue("");
});
it("keeps the selected excerpt and its source after editing a comment", () => {
  const mark = {
    path: "C:\\研发手册\\工位记录.md",
    title: "提交",
    anchor: "submit",
    selection: { from: 3, to: 7, quote: "重复提交" },
  };
  const noop = vi.fn();
  const props = {
    zh: true,
    onCopy: noop,
    onToggle: noop,
    onNavigate: vi.fn(),
    onExcerpt: noop,
  };
  const { rerender } = render(<MarksPanel {...props} marks={[mark]} />);
  const source = screen.getByRole("heading");
  expect(source).toHaveAttribute("title", mark.path);
  expect(source).toHaveTextContent(/^工位记录\.md/);
  fireEvent.click(screen.getByRole("button", { name: mark.selection.quote }));
  expect(props.onNavigate).toHaveBeenCalledWith(mark);
  rerender(<MarksPanel {...props} marks={[{ ...mark, note: "检查请求号" }]} />);
  expect(screen.getByRole("button", { name: /^重复提交/ })).toHaveAttribute(
    "aria-current",
    "true",
  );
  expect(props.onNavigate).toHaveBeenCalledTimes(1);
});

it("reviews highlights with comments, retaining provenance and target selection", () => {
  const note = vi.fn(),
    append = vi.fn(() => true),
    noop = vi.fn();
  const mark = {
    path: "/a.md",
    anchor: "",
    title: "标题",
    selection: { from: 1, to: 4, quote: "片段" },
    createdAt: Date.now(),
  };
  render(
    <MarksPanel
      zh
      marks={[mark]}
      onNote={note}
      destinations={[{ id: "b", path: "/b.md" }]}
      onAppend={append}
      onToggle={noop}
      onCopy={noop}
      onNavigate={noop}
      onExcerpt={noop}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "筛选与回顾" }));
  fireEvent.click(screen.getByText("回顾"));
  fireEvent.click(screen.getByText("7 天"));
  fireEvent.click(screen.getByText("添加批注"));
  fireEvent.change(screen.getByLabelText("批注"), { target: { value: " 所见 " } });
  fireEvent.click(screen.getByText("保存批注"));
  expect(note).toHaveBeenCalledWith(mark, "所见");
  const more = screen.getByRole("combobox", { name: "更多划线操作" });
  expect(screen.queryByText("追加到…")).toBeNull();
  fireEvent.click(more);
  fireEvent.click(screen.getByText("追加到…"));
  fireEvent.click(screen.getByText("/b.md"));
  expect(append).toHaveBeenCalledWith(mark, "b");
  fireEvent.click(more);
  fireEvent.click(screen.getByRole("option", { name: "移除" }));
  expect(screen.getByText("取消")).toHaveFocus();
  fireEvent.keyDown(screen.getByText("取消"), { key: "Escape" });
  expect(more).toHaveFocus();
  expect(screen.queryByText("确认移除")).toBeNull();
  expect(noop).not.toHaveBeenCalled();
  fireEvent.click(more);
  fireEvent.click(screen.getByText("移除"));
  fireEvent.click(screen.getByText("确认移除"));
  expect(noop).toHaveBeenCalledExactlyOnceWith(mark);
});

it("offers the three copy formats under one review control", () => {
  const mark = {
    path: "/a.md",
    anchor: "",
    title: "标题",
    selection: { from: 1, to: 3, quote: "原文" },
    createdAt: Date.now(),
  };
  const copy = vi.fn(),
    text = vi.fn();
  render(
    <MarksPanel
      zh
      marks={[mark]}
      onCopy={copy}
      onCopyText={text}
      onToggle={vi.fn()}
      onNavigate={vi.fn()}
      onExcerpt={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "筛选与回顾" }));
  fireEvent.click(screen.getByText("回顾"));
  const trigger = screen.getByRole("combobox", { name: "复制" });
  for (const name of ["复制原文", "复制摘录", "复制链接"]) {
    expect(screen.queryByText(name)).toBeNull();
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("option", { name }));
    expect(trigger).toHaveFocus();
  }
  expect(text).toHaveBeenCalledWith("原文");
  expect(copy.mock.calls).toEqual([
    [mark, true],
    [mark, false],
  ]);
});

it("collects only visible highlights, preserving comments and excluding each source from destinations", () => {
  const noop = vi.fn(),
    collect = vi.fn(() => false),
    copy = vi.fn();
  const marks = ["甲", "乙"].map((quote, i) => ({
    path: "/" + i + ".md",
    anchor: "part",
    title: "小节",
    selection: { from: 2, to: 3, quote },
    note: "批注" + i,
  }));
  render(
    <MarksPanel
      zh
      marks={marks}
      onCollect={collect}
      onCopyText={copy}
      destinations={[
        { id: "a", path: "/0.md" },
        { id: "b", path: "/other.md" },
      ]}
      onCopy={noop}
      onToggle={noop}
      onNavigate={noop}
      onExcerpt={noop}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "筛选与回顾" }));
  const first = screen.getByRole("button", { name: /甲.*批注0/ });
  fireEvent.click(screen.getByText("多选摘录"));
  expect(screen.getByRole("button", { name: /甲.*批注0/ })).toBe(first);
  fireEvent.click(screen.getByRole("button", { name: "选择 甲" }));
  expect(screen.getByText("已选 1")).toBeVisible();
  expect(noop).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("全选"));
  fireEvent.click(screen.getByText("复制汇总"));
  expect(copy.mock.calls[0]?.[0]).toMatch(
    /> 甲[\s\S]*批注0[\s\S]*0.md#part[\s\S]*> 乙[\s\S]*批注1[\s\S]*1.md#part/,
  );
  expect(screen.queryByText("追加到 /0.md")).toBeNull();
  fireEvent.click(screen.getByText("追加到 /other.md"));
  expect(collect).toHaveBeenCalledWith(marks, "b");
  expect(screen.getByText("已选 2")).toBeVisible();
  fireEvent.change(screen.getByLabelText("筛选书签和划线"), { target: { value: "乙" } });
  expect(screen.queryByText("复制汇总")).toBeNull();
  expect(noop).not.toHaveBeenCalled();
});
