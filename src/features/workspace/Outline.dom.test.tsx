import { fireEvent, render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { AppSettingsProvider } from "../../app/settings";
import { installSectionMove } from "./sectionMove";
import { Outline } from "./Outline";

it("defaults to H4 without a toolbar, searches all levels and applies preferences without navigation", () => {
  const onNavigate = vi.fn();
  const props = { markdown: "# A\n\n### B\n\n#### C\n\n##### D\n\n###### E", onNavigate };
  const ui = render(<Outline {...props} />);
  expect(ui.queryByRole("group", { name: "显示层级" })).toBeNull();
  expect(ui.getByText("C")).toBeVisible();
  expect(ui.queryByText("D")).toBeNull();
  expect(ui.queryByRole("button", { name: "折叠 · C" })).toBeNull();
  const search = ui.getByRole("searchbox");
  fireEvent.change(search, { target: { value: "E" } });
  expect(ui.getByText("E")).toBeVisible();
  fireEvent.change(search, { target: { value: "" } });
  ui.rerender(<Outline {...props} maxDepth={5} />);
  expect(ui.getByText("D")).toBeVisible();
  expect(ui.queryByText("E")).toBeNull();
  ui.rerender(<Outline {...props} maxDepth={6} />);
  expect(ui.getByText("E")).toBeVisible();
  expect(onNavigate).not.toHaveBeenCalled();
});

it("restores filters, folds and scroll for one tab, without navigating on arrows", () => {
  const views = new Map(),
    onNavigate = vi.fn();
  const show = (tabId: string) =>
    render(
      <Outline
        views={views}
        tabId={tabId}
        editorKey={7}
        markdown={"# 甲\n\n## 时序\n\n# 乙"}
        onNavigate={onNavigate}
      />,
    );
  const first = show("a");
  fireEvent.click(first.getByRole("button", { name: "折叠 · 甲" }));
  fireEvent.change(first.getByRole("searchbox"), { target: { value: "时序" } });
  first.getByRole("list").scrollTop = 84;
  first.unmount();
  const other = show("b");
  expect(other.getByRole("searchbox")).toHaveValue("");
  other.unmount();
  const next = show("a");
  expect(next.getByRole("list").scrollTop).toBe(84);
  expect(next.getByRole("searchbox")).toHaveValue("时序");
  fireEvent.keyDown(next.getByRole("searchbox"), { key: "Escape" });
  expect(next.queryByRole("button", { name: "时序" })).toBeNull();
  const heading = next.getByRole("button", { name: "甲" });
  fireEvent.keyDown(heading, { key: "ArrowRight" });
  fireEvent.keyDown(heading, { key: "ArrowDown" });
  expect(next.getByRole("button", { name: "时序" })).toHaveFocus();
  expect(onNavigate).not.toHaveBeenCalled();
  fireEvent.keyDown(document.activeElement!, { key: "Enter" });
  expect(onNavigate).toHaveBeenCalledTimes(1);
});

it("consumes the outline search Enter before handing focus to the document", () => {
  const onNavigate = vi.fn();
  const { getByRole } = render(
    <Outline markdown={"# 前言\n\n## 时序"} onNavigate={onNavigate} />,
  );
  const box = getByRole("searchbox");
  fireEvent.change(box, { target: { value: "时序" } });
  expect(fireEvent.keyDown(box, { key: "Enter", isComposing: true })).toBe(true);
  expect(onNavigate).not.toHaveBeenCalled();
  expect(fireEvent.keyDown(box, { key: "Enter" })).toBe(false);
  expect(fireEvent.keyDown(box, { key: "Enter", repeat: true })).toBe(false);
  expect(onNavigate).toHaveBeenCalledTimes(1);
});

const base = "# 文档\n\n## 甲\n\n### 细节\n\n## 乙\n\n段落\n\n## 附录\n\n";
it("a rejected move should preserve collapsed sections", () => {
  const fail = vi.fn(),
    navigate = vi.fn();
  const ui = render(
    <AppSettingsProvider storage={null} initialSettings={{ locale: "zh-CN" }}>
      <Outline
        markdown={base.replace("段落", "段落\n\n[ref]: ./other.md")}
        mode="visual"
        host={{ current: document.createElement("div") }}
        onNavigate={navigate}
        onMoveFailed={fail}
      />
    </AppSettingsProvider>,
  );
  fireEvent.click(ui.getByRole("button", { name: "折叠 · 甲" }));
  expect(ui.queryByText("细节")).toBeNull();
  fireEvent.contextMenu(ui.getByRole("button", { name: "甲" }), {
    clientX: 80,
    clientY: 100,
  });
  fireEvent.click(ui.getByText(/下移本节/));
  expect(fail).toHaveBeenCalledWith("definition");
  expect(ui.getByRole("button", { name: "甲" })).toHaveFocus();
  expect(navigate).not.toHaveBeenCalled();
  expect(!!ui.queryByText("细节")).toBe(false);
});
it("moves the folded subtree by dropping without navigating or disclosing content to other apps", () => {
  const host = document.createElement("div");
  const el = host.appendChild(document.createElement("div"));
  el.className = "visual-markdown-editor";
  const apply = vi.fn((plan: import("./sectionMove").SectionMove) => !!plan);
  const dispose = installSectionMove(el, apply);
  const navigate = vi.fn(),
    props = {
      mode: "visual" as const,
      host: { current: host },
      onMoveFailed: vi.fn(),
      onNavigate: navigate,
    };
  const ui = render(<Outline markdown={base} {...props} />);
  fireEvent.click(ui.getByRole("button", { name: "折叠 · 甲" }));
  const dataTransfer = { setData: vi.fn() },
    target = ui.getByRole("button", { name: "乙" });
  fireEvent.dragStart(ui.getByRole("button", { name: "甲" }), { dataTransfer });
  const event = new MouseEvent("dragover", { bubbles: true, cancelable: true, clientY: 9 });
  Object.defineProperty(event, "dataTransfer", { value: dataTransfer });
  fireEvent(target, event);
  expect(target).toHaveAttribute("data-drop", "after");
  fireEvent.drop(target, { dataTransfer });
  expect(dataTransfer.setData).toHaveBeenCalledWith("application/x-notespace-section", "1");
  expect(apply).toHaveBeenCalledOnce();
  ui.rerender(<Outline markdown={apply.mock.calls[0]![0].after} {...props} />);
  expect(ui.queryByText("细节")).toBeNull();
  expect(navigate).not.toHaveBeenCalled();
  dispose();
});

it("keeps section copy in the keyboard menu after a manual fold", () => {
  const copy = vi.fn(),
    navigate = vi.fn();
  const ui = render(
    <AppSettingsProvider storage={null}>
      <Outline
        markdown={"# One\n\n## Two\n\n# Three\n\n## Four"}
        onNavigate={navigate}
        onCopySection={copy}
      />
    </AppSettingsProvider>,
  );
  fireEvent.keyDown(ui.getByRole("button", { name: "One" }), { key: "ArrowLeft" });
  const trigger = ui.getByRole("button", { name: "章节操作 · Three" });
  fireEvent.click(trigger);
  const command = ui.getByRole("menuitem", { name: "复制本节 Markdown" });
  fireEvent.keyDown(command, { key: "Escape" });
  expect(trigger).toHaveFocus();
  fireEvent.click(trigger);
  fireEvent.click(ui.getByRole("menuitem", { name: "复制本节 Markdown" }));
  expect(copy).toHaveBeenCalledWith(expect.stringContaining("# Three"));
  expect(navigate).not.toHaveBeenCalled();
});
