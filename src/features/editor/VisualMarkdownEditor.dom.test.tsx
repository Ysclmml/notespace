import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { EditorView as CodeMirrorView } from "@codemirror/view";
import { StateEffect } from "@codemirror/state";
import { Editor, serializerCtx } from "@milkdown/kit/core";
import { linkTooltipAPI } from "@milkdown/kit/component/link-tooltip";
import { redo, undo } from "@milkdown/kit/prose/history";
import { TextSelection } from "@milkdown/kit/prose/state";
import { EditorView as ProseMirrorEditorView } from "@milkdown/kit/prose/view";
import { StrictMode, useState } from "react";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { LARGE_PASTE_TEXT_THRESHOLD } from "./pasteGuard";
import { MarkdownEditor } from "./MarkdownEditor";
import * as literals from "./literalMarkdown";
import * as imageSources from "./imageSource";
import { AppSettingsProvider } from "../../app/settings";
import { EditorContextMenu, useEditorContextMenu } from "../context-menu";
import { executeEditorContextMenuCommand } from "../context-menu/editorCommands";
import {
  installCodeMirrorDomMeasurementStubs,
  installImmediateIntersectionObserverStub,
} from "./spike/domTestSupport";
import {
  VISUAL_EDITOR_COMMAND_EVENT,
  VisualMarkdownEditor,
  type VisualEditorCommandDetail,
} from "./VisualMarkdownEditor";

beforeAll(() => installCodeMirrorDomMeasurementStubs());

beforeAll(() => installImmediateIntersectionObserverStub());

function dispatchClipboardPaste(target: HTMLElement, data: Partial<DataTransfer>) {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", {
    value: { getData: () => "", items: [], files: [], types: [], ...data },
  });
  fireEvent(target, event);
  return event;
}

function dispatchEditorCommand(
  target: HTMLElement,
  detail: VisualEditorCommandDetail,
): CustomEvent<VisualEditorCommandDetail> {
  const event = new CustomEvent<VisualEditorCommandDetail>(VISUAL_EDITOR_COMMAND_EVENT, {
    bubbles: true,
    cancelable: true,
    detail,
  });
  fireEvent(target, event);
  return event;
}

function dispatchDragMouseMove(target: Window, clientX: number): MouseEvent {
  const event = new MouseEvent("mousemove", {
    bubbles: true,
    buttons: 1,
    cancelable: true,
    clientX,
  });
  Object.defineProperty(event, "which", { configurable: true, value: 1 });
  target.dispatchEvent(event);
  return event;
}

// Floating UI queries :modal. In jsdom, nwsapi falls back to calling
// Element.matches(":modal") recursively. Neither editor is in a native modal.
function stubNativeModalState() {
  const matches = Element.prototype.matches;
  vi.spyOn(Element.prototype, "matches").mockImplementation(function (
    this: Element,
    selector,
  ) {
    return selector === ":modal" ? false : matches.call(this, selector);
  });
}

function captureVisualViews() {
  const views = new Set<ProseMirrorEditorView>();
  const updateState = ProseMirrorEditorView.prototype.updateState;
  vi.spyOn(ProseMirrorEditorView.prototype, "updateState").mockImplementation(function (
    this: ProseMirrorEditorView,
    state,
  ) {
    updateState.call(this, state);
    views.add(this);
  });
  return (container: HTMLElement, index = 0) =>
    waitFor(
      () => {
        const element = container.querySelectorAll(".ProseMirror")[index];
        const view = [...views].find((candidate) => candidate.dom === element);
        expect(view).toBeTruthy();
        return view!;
      },
      { timeout: 5000 },
    );
}

function visualTextPosition(view: ProseMirrorEditorView, text: string): number {
  let position = -1;
  view.state.doc.descendants((node, offset) => {
    if (position === -1 && node.isText && node.text?.includes(text)) {
      position = offset + node.text.indexOf(text);
    }
  });
  if (position < 0) throw new Error(`Visual text not found: ${text}`);
  return position;
}

describe("VisualMarkdownEditor DOM integration", () => {
  it("records the clicked caret for Undo when input wins the race with selectionchange", async () => {
    const find = captureVisualViews();
    const change = vi.fn();
    const { container } = render(
      <VisualMarkdownEditor
        documentId="jump.md"
        value={"文首\n\n## 工位报工"}
        onChange={change}
      />,
    );
    const view = await find(container);
    view.focus();
    const heading = view.dom.querySelector("h2")!;
    const end = visualTextPosition(view, "工位报工") + 4;
    const scroller = view.dom.closest<HTMLElement>(".visual-markdown-editor")!;
    scroller.scrollTop = 408;
    fireEvent(heading, new MouseEvent("pointerdown", { bubbles: true, button: 0 }));
    window.getSelection()!.collapse(heading.firstChild!, 4);
    expect(view.state.selection.head).not.toBe(end);
    fireEvent(
      view.dom,
      new InputEvent("beforeinput", { bubbles: true, inputType: "insertText", data: "单" }),
    );
    expect(view.state.selection.head).toBe(end);
    expect(change).not.toHaveBeenCalled();
    expect(undo(view.state)).toBe(false);
    act(() => view.dispatch(view.state.tr.insertText("单")));
    expect(view.state.doc.textContent).toBe("文首工位报工单");
    act(() => expect(undo(view.state, view.dispatch)).toBe(true));
    expect(view.state.selection.head).toBe(end);
    expect(view.state.doc.textContent).toBe("文首工位报工");
    expect(scroller.scrollTop).toBe(408);
    act(() => expect(redo(view.state, view.dispatch)).toBe(true));
    expect(view.state.selection.head).toBe(end + 1);
  });

  it("keeps the reading position when closing a table restores an offscreen caret", async () => {
    const find = captureVisualViews();
    const change = vi.fn();
    const { container } = render(
      <VisualMarkdownEditor
        autofocus={false}
        documentId="sample.md"
        value={"开头\n\n| 章节 | 内容 |\n| --- | --- |\n| 进度 | 说明 |"}
        onChange={change}
      />,
    );
    const view = await find(container);
    view.dom.focus();
    const selection = view.state.selection;
    const scroller = view.dom.closest<HTMLElement>(".visual-markdown-editor")!;
    fireEvent.click(view.dom.querySelector("button.workspace-table-preview")!);
    const modal = screen.getByRole<HTMLDialogElement>("dialog");
    scroller.scrollTop = 1808;
    scroller.scrollLeft = 12;
    // WebKit can reveal the caret synchronously inside HTMLDialogElement.close.
    modal.close = vi.fn(() => {
      scroller.scrollTop = scroller.scrollLeft = 0;
      view.dom.focus();
    });
    fireEvent.keyDown(modal, { key: "Escape" });
    expect(modal.close).toHaveBeenCalledOnce();
    expect(scroller.scrollTop).toBe(1808);
    expect(scroller.scrollLeft).toBe(12);
    expect(view.state.selection.eq(selection)).toBe(true);
    expect(view.dom).toHaveFocus();
    expect(change).not.toHaveBeenCalled();
  });

  it("keeps custom column colors and proportional bars local to an unsaved preview", async () => {
    const find = captureVisualViews();
    const change = vi.fn();
    const value =
      "| 班组 | 报工数 | 检验结果 | 风险 | 备注 |\n|---|---:|---|---|---|\n| 甲 | 100 | 合格 | 高 | P0 |\n| 乙 | 50 | NG | 中 | 1 |\n| 甲 | 0 | 待检 | 低 | 10% |";
    const { container } = render(
      <VisualMarkdownEditor
        autofocus={false}
        documentId="sample.md"
        value={value}
        onChange={change}
      />,
    );
    const view = await find(container);
    const original = view.state;
    const open = () => {
      fireEvent.click(view.dom.querySelector("button.workspace-table-preview")!);
      return screen.getByRole("dialog");
    };
    const modal = open();
    const guide = within(modal).getByRole("button", { name: "表格操作" });
    fireEvent.click(guide);
    expect(guide).toHaveAttribute("aria-expanded", "true");
    expect(within(modal).getByText("Home")).toBeInTheDocument();
    fireEvent.keyDown(guide, { key: "Escape", isComposing: true });
    expect(guide).toHaveAttribute("aria-expanded", "true");
    fireEvent.keyDown(guide, { key: "Escape" });
    expect(guide).toHaveAttribute("aria-expanded", "false");
    expect(guide).toHaveFocus();
    expect(modal).toBeInTheDocument();
    const display = (label: string) =>
      within(modal).getByRole("combobox", { name: label + "的显示方式" });
    const choose = (label: string, option: string) => {
      fireEvent.click(display(label));
      fireEvent.click(within(modal).getByRole("option", { name: option }));
    };
    expect(view.dom.querySelectorAll("td[data-status]")).toHaveLength(6);
    expect(modal.querySelectorAll("td[data-status]")).toHaveLength(6);
    choose("班组", "分类着色");
    choose("报工数", "数值条");
    expect(modal.querySelector("td[data-progress='100%']")).toHaveAttribute("data-measure");
    const colors = () =>
      Array.from(modal.querySelectorAll("tbody td:first-child"), (el) =>
        el.getAttribute("data-status"),
      );
    const [a, b] = colors();
    expect(a).toBeTruthy();
    expect(b).toBeTruthy();
    expect(a).not.toBe(b);
    expect(colors()).toEqual([a, b, a]);
    fireEvent.click(within(modal).getByRole("button", { name: "班组" }));
    expect(colors()).toEqual([a, a, b]);
    expect(
      Array.from(modal.querySelectorAll("td[data-progress]"), (el) =>
        el.getAttribute("data-progress"),
      ),
    ).toEqual(["100%", "0%", "50%"]);
    const sortButton = (name: string) => within(modal).getByRole("button", { name });
    fireEvent.click(sortButton("原始顺序"));
    expect(sortButton("班组")).toHaveFocus();
    expect(colors()).toEqual([a, b, a]);
    fireEvent.keyDown(sortButton("班组"), { key: "ArrowRight" });
    expect(sortButton("报工数")).toHaveFocus();
    fireEvent.keyDown(sortButton("报工数"), { key: "End" });
    expect(sortButton("备注")).toHaveFocus();
    fireEvent.keyDown(sortButton("备注"), { key: "Home" });
    expect(sortButton("班组")).toHaveFocus();
    choose("检验结果", "原文");
    expect(modal.querySelectorAll("td:nth-child(3)[data-status]")).toHaveLength(0);
    fireEvent.click(display("备注"));
    expect(within(modal).queryByRole("option", { name: "数值条" })).toBeNull();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(display("备注")).toHaveFocus();
    fireEvent.keyDown(modal, { key: "Escape" });
    const again = open();
    expect(again.querySelectorAll("td[data-status]")).toHaveLength(6);
    expect(again.querySelector("td[data-progress]")).toBeNull();
    fireEvent.keyDown(again, { key: "Escape" });
    expect(view.state.doc).toBe(original.doc);
    expect(view.state.selection.eq(original.selection)).toBe(true);
    expect(change).not.toHaveBeenCalled();
  });

  it("previews a table without changing the document, and preserves progress and alerts through edits", async () => {
    const find = captureVisualViews(),
      change = vi.fn();
    const value =
      "开头\n\n> [!TIP]\n> 测试说明\n\n| 名称 | 进度 |\n| --- | ---: |\n| A | 100% |\n| B | 9% |\n| C | 9% |\n| D | |\n\n结尾";
    const { container } = render(
      <VisualMarkdownEditor
        autofocus={false}
        documentId="table.md"
        value={value}
        onChange={change}
      />,
    );
    const view = await find(container);
    const original = view.state;
    expect(view.dom.querySelectorAll("td[data-progress]")).toHaveLength(3);
    expect(view.dom.querySelector("blockquote")).toHaveAttribute("data-callout", "tip");
    fireEvent.click(view.dom.querySelector("button.workspace-table-preview")!);
    const modal = screen.getByRole("dialog");
    const column = within(modal).getByRole("button", { name: "进度" });
    const order = () =>
      Array.from(modal.querySelectorAll("tbody tr"), (row) => row.firstChild?.textContent);
    fireEvent.click(column);
    expect(order()).toEqual(["B", "C", "A", "D"]);
    fireEvent.click(column);
    expect(order()).toEqual(["A", "B", "C", "D"]);
    fireEvent.click(column);
    expect(column.closest("th")).toHaveAttribute("aria-sort", "none");
    fireEvent.click(within(modal).getByRole("button", { name: "放大" }));
    expect(modal).toHaveTextContent("125%");
    fireEvent.keyDown(modal, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(view.state.doc).toBe(original.doc);
    expect(view.state.selection.eq(original.selection)).toBe(true);
    expect(change).not.toHaveBeenCalled();
    const pos = visualTextPosition(view, "100%");
    act(() => {
      view.dispatch(view.state.tr.insertText("35%", pos, pos + 4));
    });
    expect(view.dom.querySelector("td[data-progress]")).toHaveAttribute(
      "data-progress",
      "35%",
    );
    await waitFor(() => expect(change).toHaveBeenCalled());
    expect(change.mock.lastCall?.[0]).toContain("> [!TIP]");
    expect(change.mock.lastCall?.[0]).toContain("35%");
    expect(change.mock.lastCall?.[0]).not.toMatch(/data-progress|<button/);
    act(() => {
      expect(undo(view.state, view.dispatch)).toBe(true);
    });
    expect(view.state.doc.eq(original.doc)).toBe(true);
    expect(view.dom.querySelector("td[data-progress]")).toHaveAttribute(
      "data-progress",
      "100%",
    );
  });
  it("leaves inline links, code examples and ordinary quotes alone when persisting alerts", async () => {
    const find = captureVisualViews(),
      change = vi.fn();
    const value = [
      "开头",
      "",
      "[!NOTE]",
      "",
      "~~~txt",
      "> [!TIP]",
      "~~~",
      "",
      "> [!NOTE] 字面内容",
      "",
      "> [!TIP](./tip.md)",
      "",
      "> [!IMPORTANT]",
      "> 内容",
      "",
      "末尾",
    ].join("\n");
    const { container } = render(
      <VisualMarkdownEditor
        autofocus={false}
        documentId="notes.md"
        value={value}
        onChange={change}
      />,
    );
    const view = await find(container);
    expect(view.dom.querySelectorAll("blockquote[data-callout]")).toHaveLength(1);
    const pos = visualTextPosition(view, "末尾");
    act(() => {
      view.dispatch(view.state.tr.insertText("测试", pos));
    });
    await waitFor(() => expect(change).toHaveBeenCalled());
    const actual = change.mock.lastCall?.[0];
    expect(actual).toContain("> [!IMPORTANT]");
    expect(actual).toContain("> [!TIP]\n");
    expect(actual).toContain("\\[!NOTE]");
    expect(actual).toContain("./tip.md");
    expect(actual).not.toContain("> [!NOTE] 字面内容");
  });
  it("only decorates plain status cells and remaps edits without changing text or selection", async () => {
    const find = captureVisualViews(),
      change = vi.fn();
    const value = [
      "开头",
      "",
      "| 状态 | 说明 | Status |",
      "|:---:|---|---:|",
      "| 已完成 | 已完成 | Failed |",
      "| 待处理 | 无 | [Done](./guide.md) |",
      "| `通过` | 无 | In progress |",
      "| 未通过验证 | 无 | **Done** |",
      "",
      "结尾",
    ].join("\n");
    const { container } = render(
      <VisualMarkdownEditor
        documentId="status.md"
        autofocus={false}
        value={value}
        onChange={change}
      />,
    );
    const view = await find(container);
    const statuses = () =>
      Array.from(view.dom.querySelectorAll("td[data-status]"), (cell) => [
        cell.textContent,
        cell.getAttribute("data-status"),
      ]);
    const initial = [
      ["已完成", "done"],
      ["Failed", "blocked"],
      ["待处理", "pending"],
      ["In progress", "active"],
    ];
    expect(statuses()).toEqual(initial);
    expect(change).not.toHaveBeenCalled();
    const before = view.state.doc;
    const pos = visualTextPosition(view, "已完成");
    act(() => {
      view.dispatch(
        view.state.tr
          .setSelection(TextSelection.create(view.state.doc, pos, pos + 3))
          .insertText("进行中"),
      );
    });
    expect(view.state.selection.head).toBe(pos + 3);
    expect(statuses()[0]).toEqual(["进行中", "active"]);
    await waitFor(() =>
      expect(change).toHaveBeenCalledWith(expect.stringContaining("进行中")),
    );
    expect(change.mock.lastCall?.[0]).not.toMatch(/data-status|<span/);
    act(() => {
      expect(undo(view.state, view.dispatch)).toBe(true);
    });
    expect(view.state.doc.eq(before)).toBe(true);
    expect(statuses()).toEqual(initial);
    const header = visualTextPosition(view, "状态");
    act(() => view.dispatch(view.state.tr.insertText("备注", header, header + 2)));
    expect(statuses()).toEqual([initial[1], initial[3]]);
    act(() => {
      expect(undo(view.state, view.dispatch)).toBe(true);
    });
    act(() => view.dispatch(view.state.tr.insertText("前", 1)));
    expect(statuses()).toEqual(initial);
    const body = visualTextPosition(view, "待处理");
    act(() => view.dispatch(view.state.tr.insertText("中", body + 3)));
    expect(statuses()).toEqual([initial[0], initial[1], initial[3]]);
    act(() => view.dispatch(view.state.tr.delete(body + 3, body + 4)));
    expect(statuses()).toEqual(initial);
  });
  it("offers read-only actions at the selection without changing the document or scrolling it", async () => {
    const find = captureVisualViews(),
      run = vi.fn(),
      change = vi.fn();
    const { container } = render(
      <VisualMarkdownEditor
        readOnly
        documentId="/w/a.md"
        value="只读正文"
        onChange={change}
        onHighlightSelection={vi.fn()}
        onReadingAction={run}
      />,
    );
    const view = await find(container);
    const root = container.querySelector<HTMLElement>(".visual-markdown-editor")!;
    Object.defineProperty(container.querySelector(".reading-tools")!, "offsetHeight", {
      value: 38,
    });
    const pane = vi
      .spyOn(root, "getBoundingClientRect")
      .mockReturnValue(new DOMRect(0, 0, 500, 300));
    const range = vi
      .spyOn(Range.prototype, "getBoundingClientRect")
      .mockReturnValue(new DOMRect(8, 10, 0, 20));
    try {
      root.scrollTop = 70;
      const node = view.dom.querySelector("p")!.firstChild!;
      window.getSelection()?.setBaseAndExtent(node, 3, node, 1);
      fireEvent.pointerUp(view.dom);
      const bar = container.querySelector<HTMLElement>(".reading-tools")!;
      expect(bar.hidden).toBe(false);
      expect(bar.style.top).toBe("36px");
      expect(bar.textContent).toBe("复制划线摘录");
      fireEvent.click(bar.querySelectorAll("button")[1]!);
      expect(run).toHaveBeenCalledWith(view.dom, "highlight");
      expect(root.scrollTop).toBe(70);
      expect(change).not.toHaveBeenCalled();
      fireEvent.pointerUp(view.dom);
      fireEvent.scroll(root);
      expect(bar.hidden).toBe(true);
    } finally {
      range.mockRestore();
      pane.mockRestore();
    }
  });

  it("localizes selection actions and runs a command only on primary or keyboard activation", async () => {
    const find = captureVisualViews();
    const { container } = render(
      <VisualMarkdownEditor documentId="/a/test.md" value="正文" onChange={vi.fn()} />,
    );
    const view = await find(container);
    const button = container.querySelector<HTMLButtonElement>(
      '[data-toolbar-item="bold"]',
    )!;
    expect(button).toHaveAttribute("aria-label", "加粗");
    expect(button).not.toHaveAttribute("title");
    expect(button.dataset.hintKey).toMatch(/^(⌘|Ctrl\+)B$/);
    act(() =>
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 3))),
    );
    const original = view.state.doc;
    for (const options of [{ button: 2 }, { button: 1 }, { button: 0, ctrlKey: true }]) {
      fireEvent(button, new MouseEvent("pointerdown", { bubbles: true, ...options }));
    }
    expect(view.state.doc).toBe(original);
    fireEvent(button, new MouseEvent("pointerdown", { bubbles: true, button: 0 }));
    fireEvent.click(button, { detail: 1 });
    expect(view.dom.querySelector("strong")).toHaveTextContent("正文");
    act(() => expect(undo(view.state, view.dispatch)).toBe(true));
    expect(view.state.doc.eq(original)).toBe(true);
    fireEvent.click(button, { detail: 0 });
    expect(view.dom.querySelector("strong")).toHaveTextContent("正文");
    expect(button).not.toHaveAttribute("title");
    act(() => expect(undo(view.state, view.dispatch)).toBe(true));
    expect(view.state.doc.eq(original)).toBe(true);
  });

  it("inserts local images as a single undoable action from the menu", async () => {
    const find = captureVisualViews();
    const change = vi.fn();
    const pick = vi.fn(async () => "![](图%201.png)\n\n![](../图%282%29.jpg)");
    const { container } = render(
      <VisualMarkdownEditor
        autofocus={false}
        documentId="/a/note.md"
        value="正文"
        onImagePaste={pick}
        onChange={change}
      />,
    );
    const view = await find(container);
    await act(async () =>
      expect(await executeEditorContextMenuCommand("insertLocalImage", view.dom)).toBe(
        true,
      ),
    );
    expect(view.dom.querySelectorAll("img[data-visual-image-document]")).toHaveLength(2);
    expect(change).toHaveBeenCalledTimes(1);
    expect(change.mock.calls[0]![0]).toContain("../图%282%29.jpg");
    act(() => expect(undo(view.state, view.dispatch)).toBe(true));
    expect(view.state.doc.textContent).toBe("正文");
    expect(view.dom.querySelector("img")).toBeNull();
    act(() => expect(redo(view.state, view.dispatch)).toBe(true));
    expect(view.dom.querySelectorAll("img[data-visual-image-document]")).toHaveLength(2);
  });
  it("copies and cuts the model range from a child without image controls, with delayed cut guards", async () => {
    const find = captureVisualViews();
    const change = vi.fn();
    const { container } = render(
      <VisualMarkdownEditor
        autofocus={false}
        documentId="copy.md"
        value="**强调** 与 [资料](./note.md) ![图](./img.png)"
        onChange={change}
      />,
    );
    const view = await find(container);
    const child = view.dom.querySelector("strong")!;
    const select = () =>
      act(() => {
        view.dispatch(
          view.state.tr.setSelection(
            TextSelection.create(
              view.state.doc,
              1,
              view.state.doc.firstChild!.nodeSize - 1,
            ),
          ),
        );
      });
    select();
    const writeText = vi.fn().mockResolvedValue(undefined);
    const previous = navigator.clipboard;
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    try {
      await executeEditorContextMenuCommand("copyMarkdown", child);
      expect(writeText.mock.calls.at(-1)![0].trim()).toBe(
        "**强调** 与 [资料](./note.md) ![图](./img.png)",
      );
      await executeEditorContextMenuCommand("copyPlain", child);
      expect(writeText).toHaveBeenLastCalledWith("强调 与 资料 图");
      const data = new Map<string, string>();
      const event = new Event("copy", { bubbles: true, cancelable: true });
      Object.defineProperty(event, "clipboardData", {
        value: { setData: (k: string, v: string) => data.set(k, v) },
      });
      fireEvent(child, event);
      expect(data.get("text/plain")).toBe(writeText.mock.calls[0]![0]);
      expect(data.get("text/html")).toContain("<strong>");
      expect(data.get("text/html")).not.toContain("visual-markdown");
      const pending = executeEditorContextMenuCommand("cut", child);
      act(() =>
        view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 2))),
      );
      expect(await pending).toBe(false);
      writeText.mockRejectedValueOnce(new Error("denied"));
      select();
      expect(await executeEditorContextMenuCommand("cut", child)).toBe(false);
      expect(change).not.toHaveBeenCalled();
      await act(async () => {
        expect(await executeEditorContextMenuCommand("cut", child)).toBe(true);
      });
      expect(view.state.doc.textContent).toBe("");
      act(() => expect(undo(view.state, view.dispatch)).toBe(true));
      expect(view.dom.querySelector("a")?.getAttribute("href")).toBe("./note.md");
    } finally {
      Object.defineProperty(navigator, "clipboard", {
        value: previous,
        configurable: true,
      });
    }
  }, 15000);

  it("keeps web paste separate from both neighbouring keystrokes and strips UI chrome", async () => {
    const find = captureVisualViews();
    const change = vi.fn();
    const { container } = render(
      <VisualMarkdownEditor documentId="web.md" value="原文" onChange={change} />,
    );
    const view = await find(container);
    act(() => view.dispatch(view.state.tr.insertText("前")));
    const before = view.state.doc;
    dispatchClipboardPaste(view.dom, {
      getData: (type) =>
        type === "text/html"
          ? '<article><h2>回复</h2><button>复制代码</button><p>参考 <a href="local.md">资料</a></p><pre><code class="language-js">let x=1<br>  run()</code></pre></article>'
          : type === "text/plain"
            ? "文本"
            : "",
    });
    const pasted = view.state.doc;
    expect(pasted.textContent).not.toContain("复制代码");
    expect(change.mock.calls.at(-1)?.[0]).toContain("let x=1\n  run()");
    act(() => view.dispatch(view.state.tr.insertText("后")));
    act(() => expect(undo(view.state, view.dispatch)).toBe(true));
    expect(view.state.doc.eq(pasted)).toBe(true);
    act(() => expect(undo(view.state, view.dispatch)).toBe(true));
    expect(view.state.doc.eq(before)).toBe(true);
    act(() => expect(redo(view.state, view.dispatch)).toBe(true));
    expect(view.state.doc.eq(pasted)).toBe(true);
  });
  it("pastes IDE selections as literal code even with a rich flavour", async () => {
    const find = captureVisualViews();
    const { container } = render(
      <VisualMarkdownEditor documentId="code.md" value="" onChange={vi.fn()} />,
    );
    const view = await find(container);
    dispatchClipboardPaste(view.dom, {
      getData: (type) =>
        type === "text/html"
          ? "<h1>富格式</h1>"
          : type === "vscode-editor-data"
            ? "{}"
            : type === "text/plain"
              ? "# heading\r\n  func()"
              : "",
    });
    expect(view.state.doc.textBetween(0, view.state.doc.content.size, "\n")).toBe(
      "# heading\n  func()",
    );
    expect(view.dom.querySelector("h1")).toBeNull();
  });
  it("keeps one TeX source and fenced language across rich paste, undo and reopen", async () => {
    const { default: katex } = await import("katex");
    const find = captureVisualViews();
    const onChange = vi.fn();
    const props = { documentId: "/t/clip.md", value: "替换", onChange };
    const { container, rerender } = render(<VisualMarkdownEditor {...props} />);
    const view = await find(container);
    act(() =>
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 3))),
    );
    const html =
      "<article><h2>规则</h2><p>公式 " +
      katex.renderToString("x^2+3") +
      "。</p><ol><li><b>准备</b></li><li>计算</li></ol><p>" +
      katex.renderToString("\\frac{a}{b}", { displayMode: true }) +
      '</p><pre><code class="highlight language-python"><span>if x:</span>\n    print(x)</code></pre></article>';
    dispatchClipboardPaste(view.dom, {
      getData: (type) =>
        type === "text/html" ? html : type === "text/plain" ? "网页后备文字" : "",
    });
    expect(onChange).toHaveBeenCalledTimes(1);
    const saved = onChange.mock.calls[0]![0];
    expect(saved).toContain("公式 $x^2+3$。");
    expect(saved).toContain("$$\n\\frac{a}{b}\n$$");
    expect(saved).toContain("```python\nif x:\n    print(x)\n```");
    expect(saved).not.toContain("x2+3");
    expect(saved).toContain("**准备**");
    const summary = (v: ProseMirrorEditorView) => {
      const blocks: string[] = [];
      v.state.doc.descendants((n) => {
        if (n.type.name === "math_inline") blocks.push(n.attrs.value);
        if (n.type.name === "code_block")
          blocks.push(n.attrs.language + ":" + n.textContent);
      });
      return blocks;
    };
    const expected = ["x^2+3", "LaTeX:\\frac{a}{b}", "python:if x:\n    print(x)"];
    expect(summary(view)).toEqual(expected);
    act(() => expect(undo(view.state, view.dispatch)).toBe(true));
    expect(view.state.doc.textContent).toBe("替换");
    act(() => expect(redo(view.state, view.dispatch)).toBe(true));
    expect(summary(view)).toEqual(expected);
    rerender(<VisualMarkdownEditor key="reopen" {...props} value={saved} />);
    const reopened = await find(container);
    expect(summary(reopened)).toEqual(expected);
    await waitFor(() => expect(view.isDestroyed).toBe(true));
    // A toolbar measurement queued before reopening may finish on the old view.
    expect(view.coordsAtPos(1)).toEqual({ left: 0, right: 0, top: 0, bottom: 0 });
    expect(reopened.isDestroyed).toBe(false);
  });

  it("keeps the selected text when a rendered equation has no reliable source", async () => {
    const find = captureVisualViews();
    const notice = vi.fn(),
      change = vi.fn();
    const { container } = render(
      <VisualMarkdownEditor
        documentId="clip.md"
        value="保留"
        onChange={change}
        onPasteRejected={notice}
      />,
    );
    const view = await find(container);
    act(() =>
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 3))),
    );
    dispatchClipboardPaste(view.dom, {
      getData: (type) =>
        type === "text/html"
          ? '<span class="katex"><span class="katex-html">x2</span></span>'
          : type === "text/plain"
            ? "x2"
            : "",
    });
    expect(view.state.doc.textContent).toBe("保留");
    expect(change).not.toHaveBeenCalled();
    expect(notice).toHaveBeenCalledOnce();
    expect(view.state.selection.empty).toBe(false);
  });

  it("preserves standalone code and display formulas when pasted into an empty paragraph", async () => {
    const { default: katex } = await import("katex");
    const find = captureVisualViews();
    const onChange = vi.fn();
    const { container } = render(
      <VisualMarkdownEditor documentId="test.md" value="" onChange={onChange} />,
    );
    const view = await find(container);
    for (const [html, expected] of [
      ['<pre><code class="lang-ts">  let a = 3;</code></pre>', "```ts\n  let a = 3;\n```"],
      [katex.renderToString("a+b", { displayMode: true }), "$$\na+b\n$$"],
    ] as const) {
      dispatchClipboardPaste(view.dom, {
        getData: (type) => (type === "text/html" ? html : ""),
      });
      expect(onChange.mock.calls.at(-1)?.[0]).toContain(expected);
      act(() => expect(undo(view.state, view.dispatch)).toBe(true));
    }
  });

  it("distinguishes HTML, Markdown and literal plain text, one transaction each", async () => {
    const find = captureVisualViews();
    const change = vi.fn();
    const { container } = render(
      <VisualMarkdownEditor
        autofocus={false}
        documentId="paste.md"
        value="原文"
        onChange={change}
      />,
    );
    const view = await find(container);
    const previous = navigator.clipboard;
    const md = "## 说明\n\n> **引用**\n\n- 中文\n- $x^2$\n\n" + "```js\nprint(3)\n```";
    const html = "<p>网页<strong>样式</strong></p>";
    const readText = vi.fn(async () => md);
    const read = vi.fn(async () => [
      {
        types: ["text/plain", "text/html"],
        getType: async (t: string) => ({
          text: async () => (t === "text/html" ? html : md),
        }),
      },
    ]);
    Object.defineProperty(navigator, "clipboard", {
      value: { read, readText },
      configurable: true,
    });
    try {
      for (const cmd of ["paste", "pasteMarkdown", "pastePlain"] as const) {
        act(() => {
          view.dispatch(
            view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 3)),
          );
        });
        change.mockClear();
        await act(async () => {
          expect(await executeEditorContextMenuCommand(cmd, view.dom), cmd).toBe(true);
        });
        expect(change).toHaveBeenCalledTimes(1);
        if (cmd === "paste") {
          expect(view.state.doc.textContent).toBe("网页样式");
          expect(view.dom.querySelector("strong")?.textContent).toBe("样式");
        } else if (cmd === "pasteMarkdown") {
          const saved = change.mock.calls[0]![0];
          for (const part of ["## 说明", "> **引用**", "$x^2$", "print(3)"])
            expect(saved).toContain(part);
        } else {
          expect(view.state.doc.textBetween(0, view.state.doc.content.size, "\n")).toBe(md);
          expect(view.dom.querySelector("strong,blockquote,h2")).toBeNull();
        }
        act(() => expect(undo(view.state, view.dispatch)).toBe(true));
        expect(view.state.doc.textContent).toBe("原文");
      }
    } finally {
      Object.defineProperty(navigator, "clipboard", {
        value: previous,
        configurable: true,
      });
    }
  }, 15000);

  it("keeps mixed prose but skips a temporary image", async () => {
    const find = captureVisualViews(),
      change = vi.fn(),
      notice = vi.fn();
    const { container } = render(
      <VisualMarkdownEditor
        documentId="blob.md"
        value="原文"
        onChange={change}
        onPasteRejected={notice}
      />,
    );
    const view = await find(container);
    dispatchClipboardPaste(view.dom, {
      getData: (t) => (t === "text/html" ? '<p>段落<img src="blob:fake"></p>' : ""),
    });
    expect(view.state.doc.textContent).toContain("段落");
    expect(change.mock.calls[0]![0]).not.toContain("blob:");
    expect(notice).toHaveBeenCalledOnce();
  });
  it("previews expanded spans, then commits a single reversible rectangular paste", async () => {
    stubNativeModalState();
    const find = captureVisualViews(),
      change = vi.fn();
    const { container } = render(
      <VisualMarkdownEditor documentId="table.md" value="" onChange={change} />,
    );
    const view = await find(container);
    const before = view.state.doc;
    const html =
      '<table><tbody><tr><td rowspan="2">类别</td><td colspan="2">值</td></tr><tr><td>A</td><td>B</td></tr></tbody></table>';
    const paste = () =>
      dispatchClipboardPaste(view.dom, { getData: (t) => (t === "text/html" ? html : "") });
    paste();
    expect(change).not.toHaveBeenCalled();
    expect(
      Array.from(container.querySelectorAll("dialog td"), (e) => e.textContent),
    ).toEqual(["类别", "值", "", "", "A", "B"]);
    fireEvent.click(container.querySelector("dialog button:last-child")!);
    expect(view.state.doc.textContent).toBe("类别值AB");
    const applied = view.state.doc;
    act(() => expect(undo(view.state, view.dispatch)).toBe(true));
    expect(view.state.doc.eq(before)).toBe(true);
    paste();
    act(() => view.dispatch(view.state.tr.insertText("新文本")));
    fireEvent.click(container.querySelector("dialog button:last-child")!);
    expect(view.state.doc.textContent).toBe("新文本");
    expect(view.state.doc.eq(applied)).toBe(false);
    fireEvent.compositionStart(view.dom);
    paste();
    expect(container.querySelector("dialog")).toBeNull();
    fireEvent.compositionEnd(view.dom);
    expect(view.state.doc.textContent).toBe("新文本");
  });
  it("previews a merged table over a fully selected paragraph, never erasing adjacent text", async () => {
    stubNativeModalState();
    const find = captureVisualViews(),
      change = vi.fn(),
      reject = vi.fn();
    const { container } = render(
      <VisualMarkdownEditor
        documentId="paste.md"
        value={"前段\n\n原文\n\n后段"}
        onChange={change}
        onPasteRejected={reject}
      />,
    );
    const view = await find(container);
    const start = visualTextPosition(view, "原文"),
      before = view.state.doc;
    const select = (n: number) =>
      act(() => {
        view.dispatch(
          view.state.tr.setSelection(
            TextSelection.create(view.state.doc, start + n, start),
          ),
        );
      });
    const paste = () =>
      dispatchClipboardPaste(view.dom, {
        getData: (t) =>
          t === "text/html"
            ? '<table><tbody><tr><td colspan="2">甲</td></tr><tr><td>A</td><td>B</td></tr></tbody></table>'
            : "",
      });
    select(1);
    paste();
    expect(reject).toHaveBeenCalledOnce();
    expect(view.state.doc.eq(before)).toBe(true);
    select(2);
    paste();
    expect(container.querySelector("dialog")?.textContent).toContain("替换选中的整段");
    fireEvent.click(container.querySelector("dialog button")!);
    expect(change).not.toHaveBeenCalled();
    paste();
    fireEvent.click(container.querySelector("dialog button:last-child")!);
    expect(view.state.doc.textContent).toBe("前段甲AB后段");
    act(() => expect(undo(view.state, view.dispatch)).toBe(true));
    expect(view.state.doc.eq(before)).toBe(true);
    act(() => expect(redo(view.state, view.dispatch)).toBe(true));
    expect(view.state.doc.textContent).toBe("前段甲AB后段");
  });
  it("pastes spreadsheet cells with confirmation, reversible changes and durable breaks", async () => {
    stubNativeModalState();
    const find = captureVisualViews();
    const onChange = vi.fn(),
      onPasteRejected = vi.fn();
    const value = "| A | B |\n| --- | --- |\n| 旧 | 保留 |\n\n尾段\n";
    const props = {
      value,
      documentId: "/test/grid.md",
      onChange,
      onPasteRejected,
      locale: "zh-CN" as const,
    };
    const { container, rerender } = render(<VisualMarkdownEditor {...props} />);
    const view = await find(container);
    const start = visualTextPosition(view, "旧");
    act(() =>
      view.dispatch(
        view.state.tr.setSelection(TextSelection.create(view.state.doc, start, start + 1)),
      ),
    );
    const paste = (plain: string, html = "") =>
      dispatchClipboardPaste(view.dom, {
        getData: (type) =>
          type === "text/plain" ? plain : type === "text/html" ? html : "",
      });
    paste("x", "<table><tr><td rowspan=2>x</td></tr></table>");
    expect(onPasteRejected).toHaveBeenCalledTimes(1);
    paste("x", "<table><tr><td colspan=2>x</td></tr></table>");
    const frame = container.querySelector(".visual-markdown-editor-frame");
    expect(frame).toHaveAttribute("data-tools-hidden", "true");
    expect(container.querySelector("dialog")?.textContent).toContain("合并单元格将展开");
    expect(
      Array.from(container.querySelectorAll("dialog td"), (c) => c.textContent),
    ).toEqual(["x", ""]);
    fireEvent.click(container.querySelector("dialog button")!);
    expect(onChange).not.toHaveBeenCalled();
    expect(frame).not.toHaveAttribute("data-tools-hidden");
    const tsv = '"早上|甲\n下午"\t乙\t\r\n丙\t\t丁\r\n';
    paste(tsv);
    expect(container.querySelector("dialog")?.textContent).toContain("覆盖 1");
    fireEvent.click(container.querySelector("dialog button")!);
    expect(onChange).not.toHaveBeenCalled();
    paste(tsv);
    fireEvent.click(container.querySelector("dialog button:last-child")!);
    const cells = () => Array.from(container.querySelectorAll("td"), (n) => n.textContent);
    expect(cells()).toEqual(["早上|甲下午", "乙", "", "丙", "", "丁"]);
    expect(container.querySelector("td br[data-value]")).toBeTruthy();
    const saved = onChange.mock.calls.at(-1)![0];
    expect(saved).toContain("<BR>");
    expect(saved).toContain("\\|");
    act(() => expect(undo(view.state, view.dispatch)).toBe(true));
    expect(cells()).toEqual(["旧", "保留"]);
    act(() => expect(redo(view.state, view.dispatch)).toBe(true));
    await act(async () => {
      await Promise.resolve();
    });
    rerender(<VisualMarkdownEditor key="again" {...props} value={saved} />);
    await waitFor(() => expect(cells()).toEqual(["早上|甲下午", "乙", "", "丙", "", "丁"]));
    expect(container.querySelector("td br[data-value]")).toBeTruthy();
  });

  it("keeps single-cell plain text inside a cell and inserts an HTML table only in an empty paragraph", async () => {
    const find = captureVisualViews();
    const onChange = vi.fn();
    const { container } = render(
      <VisualMarkdownEditor value="" onChange={onChange} documentId="/test/new.md" />,
    );
    const view = await find(container);
    const paste = (plain: string, html = "") =>
      dispatchClipboardPaste(view.dom, {
        getData: (type) =>
          type === "text/plain" ? plain : type === "text/html" ? html : "",
      });
    paste(
      "A\tB\n甲\t乙",
      "<table><tr><th>A</th><th>B</th></tr><tr><td>甲</td><td>乙</td></tr></table>",
    );
    expect(container.querySelectorAll("td")).toHaveLength(2);
    const start = visualTextPosition(view, "甲");
    act(() =>
      view.dispatch(
        view.state.tr.setSelection(TextSelection.create(view.state.doc, start + 1)),
      ),
    );
    paste("早上 | 下午\n晚上");
    expect(container.querySelector("td")?.textContent).toBe("甲早上 | 下午晚上");
    expect(container.querySelectorAll("td")).toHaveLength(2);
    expect(onChange.mock.calls.at(-1)![0]).toContain("<BR>");
    act(() => expect(undo(view.state, view.dispatch)).toBe(true));
    expect(container.querySelector("td")?.textContent).toBe("甲");
  });
  it("emits the exact full Milkdown result synchronously across long-document edits", async () => {
    let editor!: Editor;
    const make = Editor.make;
    vi.spyOn(Editor, "make").mockImplementation(() => {
      editor = make();
      return editor;
    });
    const find = captureVisualViews();
    const change = vi.fn();
    const literal = vi.spyOn(literals, "literalMarkdown");
    const header = "\uFEFF---\r\ntitle: 例子\r\n---\r\n\r\n";
    const blocks = Array.from(
      { length: 206 },
      (_, i) => `段落${i} [链接](foo.md) $x_${i}$ 正文`,
    );
    blocks.splice(
      62,
      6,
      "## 标题",
      "- 甲\n- 乙",
      "1. 一\n2. 二",
      "> 引用",
      "| A | B |\n| --- | --- |\n| 乙 | 丙 |",
      "---",
    );
    blocks.splice(
      126,
      4,
      "$$\nx^2\n$$",
      "```python\nprint(42)\n```",
      "```mermaid\ngraph LR\nA-->B\n```",
      "末行  \n换行",
    );
    blocks.push(
      "- **列表**\n  - 嵌套\n  - `code`",
      "转义 \\* 字符和 https://example.org/path",
      '[有标题](foo.md "标题") [空格](<a b.md>)',
      "````text\n```\n````",
      "含有 $$a$b$$ 的行内公式",
    );
    for (let i = 0; i < 25; i++) {
      blocks.push(
        `## 小节 ${i}`,
        `推导 $x_${i}^2$ 和 $y_${i}$ 正文 (v2.0). Step: 25%`,
        `$$\n\\frac{x_${i}}{1+y}\n$$`,
        "```python\nx = 1\nprint(x)\n```",
        "```mermaid\ngraph LR\nA-->B\n```",
        "参见 [说明](资料/细节%20说明.md#要点)",
        `![配图 ${i}](img/photo-${i}.png)`,
        '![图示](<图片/a b.png> "说明")',
      );
    }
    const { container, rerender } = render(
      <VisualMarkdownEditor
        documentId="/fixture/mixed.md"
        autofocus={false}
        value={header + blocks.join("\n\n")}
        onChange={change}
      />,
    );
    const view = await find(container);
    const full = editor.action((ctx) => ctx.get(serializerCtx));
    expect(change).not.toHaveBeenCalled();
    const check = (run: () => void) => {
      change.mockClear();
      act(run);
      expect(change).toHaveBeenCalledOnce();
      expect(change.mock.lastCall?.[0]).toBe(header + full(view.state.doc));
    };
    for (const text of ["段落0 ", "标题", "丙", "print", "段落199 ", "小节 21", "嵌套"]) {
      const pos = visualTextPosition(view, text);
      check(() => view.dispatch(view.state.tr.insertText("中文*_", pos)));
    }
    const pos = visualTextPosition(view, "段落18 ");
    check(() => view.dispatch(view.state.tr.split(pos)));
    check(() => {
      expect(undo(view.state, view.dispatch)).toBe(true);
    });
    check(() => {
      expect(redo(view.state, view.dispatch)).toBe(true);
    });
    expect(literal.mock.results.some(({ value }) => value?.includes("graph LR"))).toBe(
      true,
    );
    expect(literal.mock.results.some(({ value }) => value?.includes("转义"))).toBe(true);

    const updatedHeader = header.replace("例子", "外部修改");
    const replacement = Array.from({ length: 150 }, (_, i) => `外部段落 ${i}`).join("\n\n");
    change.mockClear();
    rerender(
      <VisualMarkdownEditor
        documentId="/fixture/mixed.md"
        autofocus={false}
        value={updatedHeader + replacement}
        onChange={change}
      />,
    );
    expect(change).not.toHaveBeenCalled();
    const middle = visualTextPosition(view, "外部段落 80");
    act(() => view.dispatch(view.state.tr.insertText("新内容", middle)));
    expect(change).toHaveBeenCalledOnce();
    expect(change.mock.lastCall?.[0]).toBe(updatedHeader + full(view.state.doc));
  }, 20_000);

  it("round-trips dense tables and nested lists including unsupported neighbours", async () => {
    let editor!: Editor;
    const make = Editor.make;
    vi.spyOn(Editor, "make").mockImplementation(() => {
      editor = make();
      return editor;
    });
    const find = captureVisualViews();
    const change = vi.fn();
    const dense = [
      "![图片](img/chart.svg)",
      "![](资料/图%20片.png)",
      "![图 2](../photos/2026-01.jpg)",
      "![截图_123](img/screen_shot_123.png)",
      '![截图_123](img/screen_shot_123.png "图片 123")',
      '![a_b__c](<图 片/带 空格 (1).png> "图名_1")',
      '![image-1.png](img/设计图(1).png "标题 (1)")',
      "![a__b_3](../_images/12_22.png)",
      "- 模块一\n  - 输入校验\n    - 字段\n    - 边界检查\n  - **计算结果**\n- 记录日志",
      "| 甲 | 乙 | 丙 | 丁 |\n| :- | -: | :-: | --- |\n| 数据 | 2 | $x_1$ | [说明](资料/读我.md) |",
      "9. 第九项\n10. 第十项\n    - 子步骤\n    - 下一步",
      "| 名称 | 备注 |\n| --- | --- |\n| `test_id` | |",
      "- [ ] 待办\n  - [x] `sub_task`\n- [x] 完成",
    ];
    const extras = [
      "| 标题 | 数值 |\n| --- | --- |\n| a\\|b | `c` |\n| | 末尾 |",
      "1. 间隔\n\n2. 段落",
      "- 项目\n  - *强调* 与 `代码`",
      "- 相邻\n\n+ 不同标记\n\n- 第三个",
      "> 引用\n>\n> 1. 顺序",
    ];
    const blocks = [
      ...dense,
      ...Array.from({ length: 63 - dense.length }, (_, i) => "正文 " + i),
      "![分界图](img/64.png)",
      ...Array.from({ length: 64 }, (_, i) => "![图 " + i + "](img/photo-" + i + ".png)"),
      ...extras,
      ...Array.from({ length: 60 }, (_, i) => "末节 " + i),
      ...dense,
      "结尾",
    ];
    const { container } = render(
      <VisualMarkdownEditor
        documentId="/fixture/tables.md"
        autofocus={false}
        value={blocks.join("\n\n")}
        onChange={change}
      />,
    );
    const view = await find(container);
    expect(change).not.toHaveBeenCalled();
    const full = editor.action((ctx) => ctx.get(serializerCtx));
    for (let i = 0; i < dense.length; i++) {
      const block = view.state.doc.child(i);
      expect(literals.literalMarkdown([block])).toBe(
        full(view.state.schema.nodes.doc!.create(null, block)),
      );
    }
    const originalDoc = view.state.doc;
    const check = (fn: () => void) => {
      change.mockClear();
      act(fn);
      expect(change).toHaveBeenCalledOnce();
      expect(change.mock.lastCall?.[0]).toBe(
        originalDoc.eq(view.state.doc) ? blocks.join("\n\n") : full(view.state.doc),
      );
    };
    for (const text of ["数据", "字段", "第十项", "计算结果", "末尾", "不同标记"]) {
      const pos = visualTextPosition(view, text);
      check(() => view.dispatch(view.state.tr.insertText("新", pos)));
      check(() => view.dispatch(view.state.tr.insertText("*|", pos)));
      check(() => expect(undo(view.state, view.dispatch)).toBe(true));
      check(() => expect(redo(view.state, view.dispatch)).toBe(true));
    }
  }, 20_000);

  it("preserves opaque front matter through visual edits, undo and source changes", async () => {
    const find = captureVisualViews();
    const change = vi.fn();
    const head =
      "\uFEFF---\r\nname: review-check\r\ntags: [AI, 算法]\r\n# comment\r\n---\r\n\r\n";
    const surface = (header: string) => (
      <VisualMarkdownEditor
        documentId="/fixture/front.md"
        value={header + "正文\n"}
        onChange={change}
      />
    );
    const { container, rerender } = render(surface(head));
    const view = await find(container);
    expect(view.state.doc.textContent).toBe("正文");
    expect(change).not.toHaveBeenCalled();
    act(() => view.dispatch(view.state.tr.insertText("补", 3)));
    expect(change.mock.calls.at(-1)?.[0]).toBe(head + "正文补\n");
    act(() => {
      undo(view.state, view.dispatch);
    });
    expect(change.mock.calls.at(-1)?.[0]).toBe(head + "正文\n");
    const updated = head.replace("AI", "ML");
    rerender(surface(updated));
    act(() => view.dispatch(view.state.tr.insertText("改", 3)));
    expect(change.mock.calls.at(-1)?.[0]).toBe(updated + "正文改\n");
  });
  it("restores with animation frames suspended and does not rewind an early edit", async () => {
    const find = captureVisualViews();
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) =>
      frames.push(callback),
    );
    const change = vi.fn(),
      consumed = vi.fn(),
      report = vi.fn();
    const props = {
      autofocus: false,
      documentId: "/fixtures/occluded.md",
      value: "intro\n\ntarget",
      onChange: change,
      onViewChange: report,
      onRevealConsumed: consumed,
      initialView: { scrollTop: 44, selectionFrom: 1, selectionTo: 1 },
    };
    const { container, rerender } = render(
      <VisualMarkdownEditor
        {...props}
        reveal={{ requestId: 1, position: 1, scrollTop: 50 }}
      />,
    );
    const view = await find(container);
    const end = visualTextPosition(view, "target") + 6;
    act(() => view.dispatch(view.state.tr.insertText("字", end)));
    const scroller = container.querySelector<HTMLElement>(".visual-markdown-editor")!;
    scroller.scrollTop = 101;
    await waitFor(() => expect(consumed).toHaveBeenCalledWith(1));
    expect(scroller.scrollTop).toBe(101);
    expect(view.state.doc.textContent).toBe("introtarget字");
    rerender(
      <VisualMarkdownEditor
        {...props}
        value={change.mock.lastCall![0]}
        reveal={{ requestId: 2, position: end - 6, scrollTop: 204 }}
      />,
    );
    expect(consumed).toHaveBeenCalledWith(2);
    expect(view.state.selection.from).toBe(end - 6);
    scroller.scrollTop = 266;
    act(() => {
      for (const frame of frames.slice()) frame(performance.now());
    });
    expect(scroller.scrollTop).toBe(266);
    expect(consumed).toHaveBeenCalledTimes(2);
    expect(change).toHaveBeenCalledTimes(1);
  });

  it("keeps a scroll made before the first frame and still follows a newer navigation", async () => {
    const find = captureVisualViews();
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) =>
      frames.push(callback),
    );
    const props = {
      documentId: "/fixtures/early-scroll.md",
      value: "intro\n\ntarget",
      autofocus: true,
      initialView: { scrollTop: 40, selectionFrom: 1, selectionTo: 1 },
      onViewChange: vi.fn(),
      onChange: vi.fn(),
    };
    const { container, rerender } = render(<VisualMarkdownEditor {...props} />);
    const view = await find(container);
    const scroller = container.querySelector<HTMLElement>(".visual-markdown-editor")!;
    const previousFocus = document.activeElement;
    scroller.scrollTop = 312;
    fireEvent.scroll(scroller);
    act(() => {
      for (const callback of frames.slice()) callback(performance.now());
    });
    await waitFor(() => expect(props.onViewChange).toHaveBeenCalled());
    expect(scroller.scrollTop).toBe(312);
    expect(props.onViewChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ scrollTop: 312, viewport: true }),
    );
    expect(document.activeElement).toBe(previousFocus);
    const position = visualTextPosition(view, "target");
    rerender(
      <VisualMarkdownEditor
        {...props}
        reveal={{ requestId: 2, position, scrollTop: 204 }}
      />,
    );
    expect(view.state.selection.from).toBe(position);
    expect(scroller.scrollTop).toBe(204);
    expect(props.onChange).not.toHaveBeenCalled();
  });

  it("does not steal split focus when autofocus changes before the initial restore frame", async () => {
    const frames = new Map<number, FrameRequestCallback>();
    let nextFrame = 0;
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      frames.set(++nextFrame, callback);
      return nextFrame;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
      frames.delete(id);
    });
    const creations: ReturnType<Editor["create"]>[] = [];
    const make = Editor.make;
    vi.spyOn(Editor, "make").mockImplementation(() => {
      const editor = make();
      const create = editor.create;
      vi.spyOn(editor, "create").mockImplementation(() => {
        const creation = create();
        creations.push(creation);
        return creation;
      });
      return editor;
    });
    const onChange = vi.fn();
    const surface = (autofocus: boolean) => (
      <>
        <MarkdownEditor
          autofocus={autofocus}
          documentId="/fixtures/late-visual-focus.md"
          mode="normal"
          onChange={onChange}
          value="# Background tab\n"
        />
        <button type="button">Other split</button>
      </>
    );
    const { container, rerender, getByRole } = render(surface(true));
    await act(async () => {
      await Promise.all(creations);
    });
    expect(container.querySelector(".ProseMirror")).toBeTruthy();
    expect(frames.size).toBeGreaterThan(0);
    rerender(surface(false));
    const otherSplit = getByRole("button", { name: "Other split" });
    otherSplit.focus();
    act(() => {
      for (const id of [...frames.keys()]) {
        const callback = frames.get(id);
        frames.delete(id);
        callback?.(performance.now());
      }
    });
    expect(otherSplit).toHaveFocus();
    expect(onChange).not.toHaveBeenCalled();
  });

  // Mounting real Crepe plus embedded CodeMirror dominates jsdom CSS work;
  // allow parallel-suite headroom without changing the global test timeout.
  it("hides stale fenced-code selection after focus moves to prose, preserving the code range and Undo", async () => {
    const findView = captureVisualViews();
    const onChange = vi.fn();
    const { container } = render(
      <VisualMarkdownEditor
        autofocus={false}
        documentId="/fixtures/blur.md"
        value={"before\n\n```text\nalpha beta alpha\n```\n\nafter\n"}
        onChange={onChange}
      />,
    );
    const prose = await findView(container);
    const element = await waitFor(() => {
      const found = container.querySelector<HTMLElement>(".cm-editor");
      expect(found).toBeTruthy();
      return found!;
    });
    const code = CodeMirrorView.findFromDOM(element)!;
    act(() => {
      code.focus();
      code.dispatch({ selection: { anchor: 0, head: 5 } });
    });
    const layer = element.querySelector(".cm-selectionLayer")!;
    const background = document.createElement("div");
    background.className = "cm-selectionBackground";
    layer.append(background);
    expect(getComputedStyle(background).backgroundColor).toBe("var(--selection)");
    const before = prose.state.doc;
    act(() => {
      prose.dispatch(prose.state.tr.setSelection(TextSelection.create(prose.state.doc, 2)));
      prose.focus();
    });
    await waitFor(() => expect(element).not.toHaveClass("cm-focused"));
    expect(getComputedStyle(background).visibility).toBe("hidden");
    expect(code.state.selection.main).toMatchObject({ from: 0, to: 5 });
    expect(code.state.sliceDoc(0, 5)).toBe("alpha");
    expect(prose.state.doc.eq(before)).toBe(true);
    expect(onChange).not.toHaveBeenCalled();
    expect(undo(prose.state, prose.dispatch)).toBe(false);
  }, 15_000);

  it("edits a complete long URL in a wrapping field with native confirm, cancel and Undo semantics", async () => {
    stubNativeModalState();
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => ({
      x: 20,
      y: 20,
      left: 20,
      top: 20,
      right: 520,
      bottom: 140,
      width: 500,
      height: 120,
      toJSON: () => ({}),
    }));
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(500);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(120);
    let editor: Editor | undefined;
    const make = Editor.make;
    vi.spyOn(Editor, "make").mockImplementation(() => {
      editor = make();
      return editor;
    });
    const findView = captureVisualViews();
    const onChange = vi.fn();
    const url = `https://example.test/reference/${"long-segment/".repeat(18)}?query=中文#details`;
    const { container } = render(
      <VisualMarkdownEditor
        autofocus={false}
        documentId="/fixtures/long-link.md"
        value={`[参考](${url})\n`}
        onChange={onChange}
      />,
    );
    const view = await findView(container);
    const start = visualTextPosition(view, "参考");
    const mark = view.state.doc.nodeAt(start)!.marks[0]!;
    act(() =>
      editor!.action((ctx) => ctx.get(linkTooltipAPI.key).editLink(mark, start, start + 2)),
    );
    const area = await waitFor(() => {
      const field = container.querySelector<HTMLTextAreaElement>(
        'textarea[aria-label="链接地址"]',
      )!;
      expect(field).toBeTruthy();
      expect(field).toHaveValue(url);
      expect(field).toHaveFocus();
      return field;
    });
    expect(area.tagName).toBe("TEXTAREA");
    expect(area.wrap).toBe("soft");
    expect(getComputedStyle(area).whiteSpace).toBe("pre-wrap");
    expect(getComputedStyle(area).overflowWrap).toBe("anywhere");
    const replacement = `${url}&new=value`;
    fireEvent.input(area, { target: { value: replacement } });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.keyDown(area, { key: "Escape" });
    expect(container.querySelector(".ProseMirror a")).toHaveAttribute("href", url);
    expect(onChange).not.toHaveBeenCalled();
    act(() =>
      editor!.action((ctx) => ctx.get(linkTooltipAPI.key).editLink(mark, start, start + 2)),
    );
    await waitFor(() => expect(area).toHaveValue(url));
    fireEvent.input(area, { target: { value: replacement } });
    fireEvent.keyDown(area, { key: "Enter" });
    await waitFor(() =>
      expect(container.querySelector(".ProseMirror a")).toHaveAttribute(
        "href",
        replacement,
      ),
    );
    expect(onChange).toHaveBeenCalledOnce();
    act(() => {
      expect(undo(view.state, view.dispatch)).toBe(true);
    });
    expect(container.querySelector(".ProseMirror a")).toHaveAttribute("href", url);
  }, 90_000);

  it.each([false, true])(
    "applies only the latest anchor after initial view restoration (Strict Mode: %s)",
    async (strictMode) => {
      // Hold the initial restore frame while Crepe finishes creating its view.
      // This is the interval in which a link click used to be consumed and then
      // overwritten by the saved scroll position on the next frame.
      const frames = new Map<number, FrameRequestCallback>();
      let nextFrame = 0;
      vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
        frames.set(++nextFrame, callback);
        return nextFrame;
      });
      vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
        frames.delete(id);
      });
      const flushFrame = () => {
        for (const id of [...frames.keys()]) {
          const callback = frames.get(id);
          frames.delete(id);
          callback?.(performance.now());
        }
      };
      const creations: ReturnType<Editor["create"]>[] = [];
      const make = Editor.make;
      vi.spyOn(Editor, "make").mockImplementation(() => {
        const editor = make();
        const create = editor.create;
        vi.spyOn(editor, "create").mockImplementation(() => {
          const creation = create();
          creations.push(creation);
          return creation;
        });
        return editor;
      });
      const onChange = vi.fn();
      const onRevealConsumed = vi.fn();
      const props = {
        autofocus: false,
        documentId: "/fixtures/initial-anchor.md",
        initialView: { scrollTop: 37, selectionFrom: 1, selectionTo: 1 },
        onChange,
        onRevealConsumed,
        value: "# First\n\nbody\n\n## Destination\n",
      };
      const { container, rerender, unmount } = render(<VisualMarkdownEditor {...props} />, {
        wrapper: strictMode ? StrictMode : undefined,
      });
      await act(async () => {
        await Promise.all(creations);
      });
      expect(creations.length).toBeGreaterThan(0);
      expect(frames.size).toBeGreaterThan(0);
      const scroller = container.querySelector<HTMLElement>(".visual-markdown-editor")!;
      expect(scroller.querySelector(".ProseMirror h2")).toHaveTextContent("Destination");

      rerender(
        <VisualMarkdownEditor
          {...props}
          reveal={{ requestId: 1, anchor: "#first", scrollTop: 164 }}
        />,
      );
      const updated = { ...props, value: props.value.replace("body", "shared body") };
      const latestReveal = { requestId: 2, anchor: "#destination", scrollTop: 275 };
      rerender(<VisualMarkdownEditor {...updated} reveal={latestReveal} />);
      expect(scroller.querySelector(".ProseMirror p")).toHaveTextContent("shared body");
      expect(onChange).not.toHaveBeenCalled();
      expect(onRevealConsumed).not.toHaveBeenCalled();

      act(flushFrame);
      expect(onRevealConsumed).toHaveBeenCalledExactlyOnceWith(2);
      expect(scroller.scrollTop).toBe(275);
      // The parent clears consumed requests; later frames must not reset the view
      // or reapply that request over a subsequent user scroll.
      rerender(<VisualMarkdownEditor {...updated} />);
      scroller.scrollTop = 777;
      act(flushFrame);
      expect(scroller.scrollTop).toBe(777);
      expect(onRevealConsumed).toHaveBeenCalledOnce();
      rerender(
        <VisualMarkdownEditor
          {...updated}
          reveal={{ requestId: 3, anchor: "#first", scrollTop: 164 }}
        />,
      );
      expect(onRevealConsumed.mock.calls).toEqual([[2], [3]]);
      expect(scroller.scrollTop).toBe(164);
      unmount();
      act(flushFrame);
      expect(onRevealConsumed.mock.calls).toEqual([[2], [3]]);
    },
  );

  it("opens local excerpt links through the app and never reloads an empty href", async () => {
    const onInternalLink = vi.fn();
    const { container } = render(
      <VisualMarkdownEditor
        documentId="untitled://摘录.md"
        readOnly
        onChange={vi.fn()}
        onInternalLink={onInternalLink}
        value={"[原文](file:///a%20b.md#示例-1)\n\n[空]()\n"}
      />,
    );
    await waitFor(() =>
      expect(container.querySelectorAll(".ProseMirror a")).toHaveLength(2),
    );
    const [local, empty] = container.querySelectorAll(".ProseMirror a");
    expect(fireEvent.click(local!)).toBe(false);
    expect(fireEvent.click(empty!)).toBe(false);
    expect(onInternalLink).toHaveBeenCalledExactlyOnceWith(
      "file:///a%20b.md#示例-1",
      "current",
    );
  });
  it("renders highlights without document changes or selection movement", async () => {
    const find = captureVisualViews(),
      onChange = vi.fn();
    const mark = {
      path: "/a.md",
      title: "",
      anchor: "",
      selection: { from: 1, to: 3, quote: "原文" },
    };
    const element = (marks: (typeof mark)[]) => (
      <VisualMarkdownEditor
        readOnly
        documentId="/a.md"
        value="原文段落"
        onChange={onChange}
        highlights={marks}
      />
    );
    const { container, rerender } = render(element([]));
    const view = await find(container);
    const selection = view.state.selection;
    rerender(element([mark]));
    expect(container.querySelector(".reading-highlight")).toHaveTextContent("原文");
    rerender(element([{ ...mark, selection: { ...mark.selection, quote: "错误" } }]));
    expect(container.querySelector(".reading-highlight")).toBeNull();
    expect(selection.eq(view.state.selection)).toBe(true);
    expect(onChange).not.toHaveBeenCalled();
  });
  it("routes relative and fragment links exactly once from visual pointer gestures", async () => {
    const onInternalLink = vi.fn();
    const onChange = vi.fn();
    const { container } = render(
      <VisualMarkdownEditor
        autofocus={false}
        documentId="/fixtures/visual-links.md"
        onChange={onChange}
        onInternalLink={onInternalLink}
        value={
          "[**Next**](../guide/My%20Note.md#start)\n\n[Section](#本节)\n\n[Website](https://example.test/docs?q=hello#section)\n"
        }
      />,
    );
    const label = await waitFor(() => {
      const element = container.querySelector<HTMLElement>(".ProseMirror strong a");
      expect(element).toHaveTextContent("Next");
      return element!;
    });
    const originalLocation = window.location.href;
    const gestures = [
      { type: "click", button: 0, disposition: "current" },
      { type: "click", button: 0, metaKey: true, disposition: "newBackground" },
      { type: "click", button: 0, ctrlKey: true, disposition: "newBackground" },
      {
        type: "click",
        button: 0,
        metaKey: true,
        shiftKey: true,
        disposition: "newForeground",
      },
      { type: "auxclick", button: 1, disposition: "newBackground" },
    ];

    for (const { type, disposition, ...pointer } of gestures) {
      onInternalLink.mockClear();
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, ...pointer });
      fireEvent(label, event);
      expect(event.defaultPrevented).toBe(true);
      expect(onInternalLink).toHaveBeenCalledExactlyOnceWith(
        "../guide/My%20Note.md#start",
        disposition,
      );
    }

    onInternalLink.mockClear();
    fireEvent.click(
      container.querySelector<HTMLAnchorElement>('.ProseMirror a[href="#本节"]')!,
    );
    expect(onInternalLink).toHaveBeenCalledExactlyOnceWith("#本节", "current");
    onInternalLink.mockClear();
    fireEvent.click(
      container.querySelector<HTMLAnchorElement>(
        '.ProseMirror a[href="https://example.test/docs?q=hello#section"]',
      )!,
    );
    expect(onInternalLink).toHaveBeenCalledExactlyOnceWith(
      "https://example.test/docs?q=hello#section",
      "current",
    );
    onInternalLink.mockClear();
    fireEvent(label, new MouseEvent("auxclick", { bubbles: true, button: 2 }));
    expect(onInternalLink).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
    expect(window.location.href).toBe(originalLocation);
  });

  it("keeps visual link callbacks attached to their instance after a split-focus update", async () => {
    const opened = vi.fn();
    function VisualSplit() {
      const [focused, setFocused] = useState("right");
      return (
        <>
          {["left", "right"].map((id) => (
            <section key={id} onPointerDownCapture={() => setFocused(id)}>
              <VisualMarkdownEditor
                autofocus={focused === id}
                documentId="/fixtures/shared-visual.md"
                instanceId={id}
                onChange={vi.fn()}
                onInternalLink={(target, disposition) =>
                  opened(id, focused, target, disposition)
                }
                value="[Next](./next.md#detail)"
              />
            </section>
          ))}
        </>
      );
    }
    const { container } = render(<VisualSplit />);
    const links = await waitFor(() => {
      const nodes = [...container.querySelectorAll<HTMLAnchorElement>(".ProseMirror a")];
      expect(nodes).toHaveLength(2);
      return nodes;
    });
    const originalEditors = [...container.querySelectorAll(".ProseMirror")];
    fireEvent.pointerDown(links[0]!, { button: 0 });
    fireEvent.click(links[0]!);
    expect(opened).toHaveBeenCalledExactlyOnceWith(
      "left",
      "left",
      "./next.md#detail",
      "current",
    );
    expect([...container.querySelectorAll(".ProseMirror")]).toEqual(originalEditors);
    opened.mockClear();
    fireEvent.pointerDown(links[1]!, { button: 1 });
    fireEvent(links[1]!, new MouseEvent("auxclick", { bubbles: true, button: 1 }));
    expect(opened).toHaveBeenCalledExactlyOnceWith(
      "right",
      "right",
      "./next.md#detail",
      "newBackground",
    );
  });

  it.each([
    "./next.md#detail",
    "http://localhost:8080/docs",
    "https://example.test/docs?q=hello#section",
  ])(
    "routes Milkdown's mounted hover-preview link %s through the application",
    async (target) => {
      const onInternalLink = vi.fn();
      const onChange = vi.fn();
      const { container } = render(
        <VisualMarkdownEditor
          autofocus={false}
          documentId="/fixtures/preview-link.md"
          onChange={onChange}
          onInternalLink={onInternalLink}
          value={`[Next](${target})`}
        />,
      );
      const previewLink = await waitFor(() => {
        const anchor = container.querySelector<HTMLAnchorElement>(
          ".milkdown-link-preview a.link-display",
        );
        expect(anchor).toBeTruthy();
        return anchor!;
      });
      // Use Crepe's actual mounted anchor. Set the hover target directly because
      // jsdom cannot provide the text geometry needed by Floating UI positioning.
      previewLink.setAttribute("href", target);
      expect(previewLink.closest(".ProseMirror")).toBeNull();
      expect(onInternalLink).not.toHaveBeenCalled();

      for (const gesture of [
        { type: "click", button: 0, disposition: "current" },
        { type: "click", button: 0, metaKey: true, disposition: "newBackground" },
        { type: "auxclick", button: 1, disposition: "newBackground" },
      ]) {
        onInternalLink.mockClear();
        const event = new MouseEvent(gesture.type, {
          bubbles: true,
          cancelable: true,
          ...gesture,
        });
        fireEvent(previewLink, event);
        expect(event.defaultPrevented).toBe(true);
        expect(onInternalLink).toHaveBeenCalledExactlyOnceWith(target, gesture.disposition);
      }
      expect(onChange).not.toHaveBeenCalled();
    },
  );

  it("maps passive visual updates while preserving focus, scroll, and the local Undo history", async () => {
    const findView = captureVisualViews();
    const onChange = vi.fn();
    const onViewChange = vi.fn();
    const props = {
      autofocus: false,
      documentId: "/tmp/shared-visual.md",
      onChange,
      onViewChange,
    };
    const { container, rerender } = render(
      <>
        <button type="button">outside</button>
        <VisualMarkdownEditor {...props} value={"first\n\nsecond\n"} />
      </>,
    );
    const view = await findView(container);
    await waitFor(() => expect(onViewChange).toHaveBeenCalled());
    const second = visualTextPosition(view, "second");
    act(() => {
      const transaction = view.state.tr.insertText("!", second + 6);
      view.dispatch(
        transaction.setSelection(TextSelection.create(transaction.doc, second + 2)),
      );
    });
    const scroller = container.querySelector<HTMLElement>(".visual-markdown-editor")!;
    scroller.scrollTop = 190;
    const outside = container.querySelector("button")!;
    outside.focus();
    onChange.mockClear();

    rerender(
      <>
        <button type="button">outside</button>
        <VisualMarkdownEditor {...props} value={"new first\n\nsecond!\n"} />
      </>,
    );

    expect(await findView(container)).toBe(view);
    expect(view.state.selection.from).toBe(second + 6);
    expect(scroller.scrollTop).toBe(190);
    expect(document.activeElement).toBe(outside);
    expect(onChange).not.toHaveBeenCalled();
    act(() => expect(undo(view.state, view.dispatch)).toBe(true));
    expect(view.state.doc.textContent).toBe("new firstsecond");
    act(() => expect(undo(view.state, view.dispatch)).toBe(false));
  });

  it("shares visual text across instances without broadcasting a passive synchronization", async () => {
    const findView = captureVisualViews();
    const callbacks = [vi.fn(), vi.fn()];
    const reports = [vi.fn(), vi.fn()];
    function SharedVisual() {
      const [value, setValue] = useState("first\n\nsecond\n");
      return (
        <>
          {callbacks.map((callback, index) => (
            <VisualMarkdownEditor
              key={index}
              autofocus={false}
              documentId="/tmp/same-visual.md"
              instanceId={`visual-${index}`}
              value={value}
              onViewChange={reports[index]}
              onChange={(next) => {
                callback(next);
                setValue(next);
              }}
            />
          ))}
        </>
      );
    }
    const { container } = render(<SharedVisual />);
    const first = await findView(container);
    const second = await findView(container, 1);
    await waitFor(() => expect(reports[1]).toHaveBeenCalled());
    const position = visualTextPosition(second, "second") + 2;
    act(() =>
      second.dispatch(
        second.state.tr.setSelection(TextSelection.create(second.state.doc, position)),
      ),
    );
    act(() => first.dispatch(first.state.tr.insertText("left ", 1)));
    await waitFor(() => expect(second.state.doc.textContent).toBe("left firstsecond"));
    expect(second.state.selection.from).toBe(position + 5);
    expect(callbacks[0]).toHaveBeenCalledOnce();
    expect(callbacks[1]).not.toHaveBeenCalled();
    act(() => expect(undo(second.state, second.dispatch)).toBe(false));
  });

  it("defers visual synchronization during IME and publishes a merged final draft", async () => {
    const findView = captureVisualViews();
    const onChange = vi.fn();
    const onViewChange = vi.fn();
    const props = {
      autofocus: false,
      documentId: "/tmp/visual-ime.md",
      onChange,
      onViewChange,
    };
    const { container, rerender } = render(
      <VisualMarkdownEditor {...props} value={"first\n\nsecond\n"} />,
    );
    const view = await findView(container);
    await waitFor(() => expect(onViewChange).toHaveBeenCalled());
    fireEvent.compositionStart(view.dom);
    rerender(<VisualMarkdownEditor {...props} value={"new first\n\nsecond\n"} />);
    expect(view.state.doc.textContent).toBe("firstsecond");
    act(() =>
      view.dispatch(view.state.tr.insertText("中文", visualTextPosition(view, "second"))),
    );
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.compositionEnd(view.dom);
    await waitFor(() => expect(view.state.doc.textContent).toBe("new first中文second"));
    expect(onChange).toHaveBeenCalledOnce();
    expect(onChange).toHaveBeenLastCalledWith("new first\n\n中文second\n");
  });

  it("accepts external structural Markdown changes without adding an Undo step", async () => {
    const findView = captureVisualViews();
    const onChange = vi.fn();
    const onViewChange = vi.fn();
    const props = {
      autofocus: false,
      documentId: "/tmp/visual-structure.md",
      onChange,
      onViewChange,
    };
    const { container, rerender } = render(
      <VisualMarkdownEditor {...props} value={"# Heading\n\nbody\n"} />,
    );
    const view = await findView(container);
    await waitFor(() => expect(onViewChange).toHaveBeenCalled());

    rerender(<VisualMarkdownEditor {...props} value={"## Heading\n\n**body**\n"} />);

    expect(container.querySelector(".ProseMirror h2")).toHaveTextContent("Heading");
    expect(container.querySelector(".ProseMirror strong")).toHaveTextContent("body");
    expect(onChange).not.toHaveBeenCalled();
    act(() => expect(undo(view.state, view.dispatch)).toBe(false));

    rerender(
      <VisualMarkdownEditor
        {...props}
        value={"| Column | Value |\n| --- | --- |\n| one | two |\n"}
      />,
    );
    expect(container.querySelector(".ProseMirror table")).toHaveTextContent("one");
    expect(onChange).not.toHaveBeenCalled();
    act(() => expect(undo(view.state, view.dispatch)).toBe(false));

    rerender(<VisualMarkdownEditor {...props} value={"```text\nfirst\n```\n"} />);
    const codeView = await waitFor(() => {
      const element = container.querySelector<HTMLElement>(
        ".milkdown-code-block .cm-editor",
      );
      expect(element).toBeTruthy();
      return CodeMirrorView.findFromDOM(element!)!;
    });
    const scrollRequests: boolean[] = [];
    codeView.dispatch({
      effects: StateEffect.appendConfig.of(
        CodeMirrorView.updateListener.of((update) => {
          for (const transaction of update.transactions) {
            if (transaction.docChanged) scrollRequests.push(transaction.scrollIntoView);
          }
        }),
      ),
    });
    const scroller = container.querySelector<HTMLElement>(".visual-markdown-editor")!;
    scroller.scrollTop = 280;

    rerender(<VisualMarkdownEditor {...props} value={"```text\nnew first\n```\n"} />);

    expect(codeView.state.doc.toString()).toBe("new first");
    expect(scrollRequests).toEqual([false]);
    expect(scroller.scrollTop).toBe(280);
    expect(onChange).not.toHaveBeenCalled();
    act(() => expect(undo(view.state, view.dispatch)).toBe(false));
  }, 15_000);

  it("renders TeX bracket math without converting code literals or changing on mount", async () => {
    const findView = captureVisualViews();
    const onChange = vi.fn();
    const source = [
      String.raw`Inline \(a_t + b_t\), existing $c_t$.`,
      "",
      String.raw`\[`,
      String.raw`q'_t = R_t q_t, \qquad k'_s = R_s k_s`,
      String.raw`\]`,
      "",
      "$$",
      "z = 1",
      "$$",
      "",
      "Inline code: `\\(literal\\)`.",
      "",
      "```text",
      String.raw`\[fenced\]`,
      "```",
      "",
      String.raw`    \(indented\)`,
      "",
      String.raw`Unclosed \(not math`,
      "",
    ].join("\n");
    const { container } = render(
      <VisualMarkdownEditor
        autofocus={false}
        documentId="/tmp/bracket-math.md"
        onChange={onChange}
        value={source}
      />,
    );
    const view = await findView(container);

    await waitFor(() => {
      const values = Array.from(
        container.querySelectorAll<HTMLElement>('[data-type="math_inline"]'),
      ).map((element) => element.dataset.value);
      expect(values).toEqual(expect.arrayContaining(["a_t + b_t", "c_t"]));
      expect(values).toHaveLength(2);
      expect(container.querySelectorAll(".katex-display")).toHaveLength(2);
      for (const equation of container.querySelectorAll(
        '.katex-display, [data-type="math_inline"]',
      )) {
        expect(getComputedStyle(equation).overflowX).toBe("auto");
      }
    });

    const codeSources = Array.from(container.querySelectorAll<HTMLElement>(".cm-editor"))
      .map((element) => CodeMirrorView.findFromDOM(element)?.state.doc.toString())
      .filter((value): value is string => value !== undefined);
    expect(codeSources).toEqual(
      expect.arrayContaining([String.raw`\[fenced\]`, String.raw`\(indented\)`]),
    );
    expect(container.querySelector("code")).toHaveTextContent(String.raw`\(literal\)`);
    expect(container).toHaveTextContent("Unclosed (not math");
    expect(onChange).not.toHaveBeenCalled();

    act(() => {
      view.dispatch(
        view.state.tr.insertText("Changed ", visualTextPosition(view, "Inline")),
      );
    });

    await waitFor(() => expect(onChange).toHaveBeenCalledOnce());
    const serialized = onChange.mock.lastCall?.[0] as string;
    expect(serialized).toContain("Changed Inline $a_t + b_t$, existing $c_t$.");
    expect(serialized).toContain(
      ["$$", String.raw`q'_t = R_t q_t, \qquad k'_s = R_s k_s`, "$$"].join("\n"),
    );
    expect(serialized).toContain(["$$", "z = 1", "$$"].join("\n"));
    expect(serialized).toContain(String.raw`\(literal\)`);
    expect(serialized).toContain(String.raw`\[fenced\]`);
    expect(serialized).toContain(String.raw`\(indented\)`);
    expect(serialized).not.toContain("$$fenced$$");
    expect(serialized).not.toContain("$$indented$$");

    act(() => expect(undo(view.state, view.dispatch)).toBe(true));
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(2));
    const undone = onChange.mock.lastCall?.[0] as string;
    expect(undone).not.toContain("Changed Inline");
    expect(undone).toBe(source);
  }, 30_000);

  it("keeps an empty visual document free of Crepe's English placeholder", async () => {
    const { container } = render(
      <VisualMarkdownEditor
        autofocus={false}
        documentId="/tmp/empty.md"
        onChange={vi.fn()}
        value=""
      />,
    );

    await waitFor(() => expect(container.querySelector(".ProseMirror")).toBeTruthy());
    expect(container.querySelector("[data-placeholder]")).toBeNull();
    expect(container).not.toHaveTextContent("Please enter");
  });

  it("executes semantic block commands without exposing Markdown source", async () => {
    const onChange = vi.fn();
    const { container } = render(
      <VisualMarkdownEditor
        autofocus={false}
        documentId="/tmp/semantic-commands.md"
        onChange={onChange}
        value="可视化正文"
      />,
    );

    const editor = await waitFor(() => {
      const mounted = container.querySelector<HTMLElement>(".visual-markdown-editor");
      expect(mounted?.querySelector(".ProseMirror p")).toHaveTextContent("可视化正文");
      return mounted!;
    });
    const headingEvent = dispatchEditorCommand(editor, { command: "heading2" });
    expect(headingEvent.defaultPrevented).toBe(true);
    await waitFor(() => {
      const mounted = container.querySelector<HTMLElement>(".ProseMirror h2");
      expect(mounted).toHaveTextContent("可视化正文");
      return mounted!;
    });
    expect(container.querySelector(".ProseMirror")?.textContent).not.toContain("##");
    await waitFor(() =>
      expect(onChange).toHaveBeenLastCalledWith(expect.stringContaining("## 可视化正文")),
    );

    const paragraphEvent = dispatchEditorCommand(editor, { command: "paragraph" });
    expect(paragraphEvent.defaultPrevented).toBe(true);
    await waitFor(() =>
      expect(container.querySelector(".ProseMirror p")).toHaveTextContent("可视化正文"),
    );
  });

  it("skips structural scans for long table edits but keeps list numbering and heading IDs live", async () => {
    const findView = captureVisualViews();
    const onChange = vi.fn();
    const value = [
      "# 重复",
      "7. 甲\n8. 乙",
      "| 列 |\n| --- |\n| 单元格 |",
      "## 重复",
      "长文段落".repeat(6300),
    ].join("\n\n");
    const { container } = render(
      <VisualMarkdownEditor
        autofocus={false}
        documentId="/tmp/long-list.md"
        value={value}
        onChange={onChange}
      />,
    );
    const view = await findView(container);
    const ids = () => [...view.dom.querySelectorAll("h1,h2")].map((h) => h.id);
    const initialIds = ids();
    const cell = visualTextPosition(view, "单元格");
    act(() =>
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, cell))),
    );
    expect(onChange).not.toHaveBeenCalled();
    const first = view.state.tr.insertText("新");
    const scan = vi.spyOn(first.doc, "descendants");
    act(() => view.dispatch(first));
    expect(scan).not.toHaveBeenCalled();
    scan.mockRestore();
    expect(onChange).toHaveBeenLastCalledWith(expect.stringContaining("新单元格"));
    expect(ids()).toEqual(initialIds);

    const list = view.state.doc.child(1);
    const listPos = view.state.doc.child(0).nodeSize;
    // Pasted structure carries metadata, so the next generic transaction
    // still needs to normalize the labels even if it only edits a paragraph.
    act(() =>
      view.dispatch(
        view.state.tr
          .setNodeMarkup(listPos, undefined, { ...list.attrs, order: 10 })
          .setMeta("uiEvent", "paste"),
      ),
    );
    const label = () => view.state.doc.child(1).child(1).attrs.label;
    expect(label()).toBe("8.");
    act(() => view.dispatch(view.state.tr.insertText("再", cell)));
    expect(label()).toBe("11.");
    act(() =>
      view.dispatch(
        view.state.tr.setNodeMarkup(listPos, undefined, { ...list.attrs, order: 20 }),
      ),
    );
    expect(label()).toBe("21.");

    const composing = vi.spyOn(view, "composing", "get").mockReturnValue(true);
    act(() => view.dispatch(view.state.tr.insertText("同", 1, 2)));
    expect(ids()).toEqual(initialIds);
    composing.mockRestore();
    act(() => view.dispatch(view.state.tr.insertText("值", cell)));
    expect(ids()[1]).toBe(initialIds[0]);
    expect(ids()[0]).not.toBe(initialIds[0]);
  }, 15_000);

  it("checks table alignment on a new edit branch after undoing a long prose edit", async () => {
    const findView = captureVisualViews();
    const change = vi.fn();
    const value = "| 列 |\n| :--- |\n| 单元格 |\n\n" + "长文段落".repeat(6300);
    const { container } = render(
      <VisualMarkdownEditor
        autofocus={false}
        documentId="/tmp/long-table.md"
        value={value}
        onChange={change}
      />,
    );
    const view = await findView(container);
    const paragraph = visualTextPosition(view, "长文段落");
    act(() => view.dispatch(view.state.tr.insertText("新", paragraph)));
    act(() => expect(undo(view.state, view.dispatch)).toBe(true));
    const table = () => view.state.doc.firstChild!;
    const header = table().firstChild!.firstChild!;
    const body = () => table().child(1).firstChild!;
    const align = (alignment: string) =>
      view.state.tr.setNodeMarkup(2, undefined, { ...header.attrs, alignment });
    act(() => view.dispatch(align("right")));
    expect(body().attrs.alignment).toBe("right");
    act(() =>
      view.dispatch(view.state.tr.insertText("改", visualTextPosition(view, "单元格"))),
    );
    expect(body().textContent).toBe("改单元格");
    expect(body().attrs.alignment).toBe("right");
    expect(change).toHaveBeenLastCalledWith(expect.stringContaining("改单元格"));
  }, 15_000);

  it("prepares duplicate and nested headings in a long note without dirtying it or adding an Undo step", async () => {
    const findView = captureVisualViews();
    const onChange = vi.fn();
    const value = [
      "# Model A",
      "> ## Model A",
      "### Model A",
      "注意力权重计算。".repeat(3100),
      "| A | B |\n| --- | --- |\n| q | k |",
    ].join("\n\n");
    const { container } = render(
      <VisualMarkdownEditor
        autofocus={false}
        documentId="/tmp/headings.md"
        onChange={onChange}
        value={value}
      />,
    );
    const view = await findView(container);
    const ids = () => [...view.dom.querySelectorAll("h1,h2,h3")].map((h) => h.id);
    const initial = ["model-a", "model-a-#2", "model-a-#3"];
    expect(ids()).toEqual(initial);
    expect(view.state.doc.lastChild?.type.name).toBe("paragraph");
    expect(onChange).not.toHaveBeenCalled();
    expect(undo(view.state)).toBe(false);

    act(() => view.dispatch(view.state.tr.insertText("B", 7, 8)));
    expect(ids()).toEqual(["model-b", "model-a", "model-a-#2"]);
    expect(onChange).toHaveBeenLastCalledWith(expect.stringContaining("# Model B"));
    act(() => {
      expect(undo(view.state, view.dispatch)).toBe(true);
    });
    expect(ids()).toEqual(initial);
    expect(undo(view.state)).toBe(false);
  }, 15_000);

  it("does not mark a Mermaid document changed while components initialize", async () => {
    const onChange = vi.fn();
    const { container } = render(
      <VisualMarkdownEditor
        autofocus={false}
        documentId="/tmp/diagram.md"
        onChange={onChange}
        value={["# 图表", "", "```mermaid", "flowchart LR", "  A --> B", "```"].join("\n")}
      />,
    );

    await waitFor(() => expect(container.querySelector(".ProseMirror")).toBeTruthy());
    await new Promise((resolve) => window.setTimeout(resolve, 350));
    expect(onChange).not.toHaveBeenCalled();
  }, 15_000);

  it("keeps tables visual, routes links, and rejects a pathological paste", async () => {
    const onChange = vi.fn();
    const onInternalLink = vi.fn();
    const onPasteRejected = vi.fn();
    const { container } = render(
      <VisualMarkdownEditor
        autofocus={false}
        documentId="/tmp/current.md"
        onChange={onChange}
        onInternalLink={onInternalLink}
        onPasteRejected={onPasteRejected}
        value={[
          "| 阶段 | 时间 |",
          "| --- | ---: |",
          "| 起稿 | 15 分钟 |",
          "",
          "[打开下一篇](./next.md)",
        ].join("\n")}
      />,
    );

    await waitFor(() =>
      expect(container.querySelector(".milkdown-table-block table")).toBeTruthy(),
    );
    expect(container.querySelector(".ProseMirror")?.textContent).not.toContain("| ---");

    const link = container.querySelector<HTMLAnchorElement>(
      '.ProseMirror a[href="./next.md"]',
    );
    if (!link) throw new Error("Visual Markdown link was not mounted");
    fireEvent.click(link);
    expect(onInternalLink).toHaveBeenCalledWith("./next.md", "current");

    const editor = container.querySelector<HTMLElement>(".ProseMirror");
    if (!editor) throw new Error("Visual Markdown editor was not mounted");
    const paste = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(paste, "clipboardData", {
      value: {
        getData: () =>
          "data:image/png;base64," + "A".repeat(LARGE_PASTE_TEXT_THRESHOLD + 1),
      },
    });
    fireEvent(editor, paste);

    expect(paste.defaultPrevented).toBe(true);
    expect(onPasteRejected).toHaveBeenCalledOnce();
    expect(onChange).not.toHaveBeenCalled();

    const firstCell = container.querySelector<HTMLElement>(
      ".milkdown-table-block tbody td p",
    );
    if (!firstCell) throw new Error("Editable table cell was not mounted");
    firstCell.textContent = "完成起稿";
    fireEvent.input(firstCell, { data: "完成", inputType: "insertText" });
    await waitFor(() =>
      expect(onChange).toHaveBeenCalledWith(expect.stringContaining("完成起稿")),
    );
  });

  it("inserts and edits a table through a visual grid and semantic commands", async () => {
    const onChange = vi.fn();
    const { container } = render(
      <VisualMarkdownEditor
        autofocus={false}
        documentId="/tmp/table-grid.md"
        onChange={onChange}
        value=""
      />,
    );

    const editor = await waitFor(() => {
      const mounted = container.querySelector<HTMLElement>(".visual-markdown-editor");
      expect(mounted?.querySelector(".ProseMirror")).toBeTruthy();
      return mounted!;
    });
    expect(container.querySelector('button[title="插入表格"]')).toBeNull();
    expect(container.querySelector('[data-testid="table-grid-popover"]')).toBeNull();
    const insertEvent = dispatchEditorCommand(editor, { command: "insertTable" });
    expect(insertEvent.defaultPrevented).toBe(true);
    expect(container.querySelector(".workspace-table-scroll")).toBeNull();
    let gridCell = await waitFor(() => {
      const mounted = container.querySelector<HTMLButtonElement>(
        'button[aria-label="4 行 × 5 列"]',
      );
      expect(mounted).toBeTruthy();
      return mounted!;
    });
    fireEvent.mouseEnter(gridCell);
    expect(container.querySelector('[data-testid="table-grid-popover"]')).toHaveTextContent(
      "4 行 × 5 列",
    );
    fireEvent.pointerDown(document.body);
    await waitFor(() =>
      expect(container.querySelector('[data-testid="table-grid-popover"]')).toBeNull(),
    );
    const reopenEvent = dispatchEditorCommand(editor, { command: "insertTable" });
    expect(reopenEvent.defaultPrevented).toBe(true);
    gridCell = await waitFor(() => {
      const mounted = container.querySelector<HTMLButtonElement>(
        'button[aria-label="4 行 × 5 列"]',
      );
      expect(mounted).toBeTruthy();
      return mounted!;
    });
    fireEvent.click(gridCell);

    await waitFor(() => {
      const mounted = container.querySelector<HTMLTableElement>(
        '.workspace-table-scroll[data-table-view="resizable"] table',
      );
      expect(mounted).toBeTruthy();
      return mounted!;
    });
    const currentTable = () => {
      const mounted = container.querySelector<HTMLTableElement>(
        '.workspace-table-scroll[data-table-view="resizable"] table',
      );
      if (!mounted) throw new Error("Visual table was not mounted");
      return mounted;
    };
    expect(currentTable().querySelectorAll("tr")).toHaveLength(4);
    expect(currentTable().querySelectorAll("tr:first-child th")).toHaveLength(5);
    expect(container.querySelector(".ProseMirror")?.textContent).not.toContain("| ---");
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(onChange.mock.calls.at(-1)?.[0]).toMatch(/^\|.*\|/u);
    const firstHeaderParagraph = currentTable().querySelector<HTMLElement>("th p");
    if (!firstHeaderParagraph) throw new Error("Editable table header was not mounted");
    firstHeaderParagraph.textContent = "标题";
    fireEvent.input(firstHeaderParagraph, { data: "标题", inputType: "insertText" });
    await waitFor(() => expect(onChange.mock.calls.at(-1)?.[0]).toContain("标题"));

    const toggle = container.querySelector<HTMLButtonElement>(
      'button[aria-label="表格工具"]',
    )!;
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(container.querySelector(".visual-markdown-editor__table-tools")).toBeNull();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    fireEvent.pointerDown(document.body);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    const centerColumn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="居中对齐当前列"]',
    );
    if (!centerColumn) throw new Error("Table alignment tools were not mounted");
    fireEvent.click(centerColumn);
    await waitFor(() =>
      expect(currentTable().querySelector("th")?.style.textAlign).toBe("center"),
    );
    await waitFor(() => expect(onChange.mock.calls.at(-1)?.[0]).toMatch(/\|\s*:-+:\s*\|/u));

    const resizeButton = container.querySelector<HTMLButtonElement>(
      'button[title="调整表格大小"]',
    );
    if (!resizeButton) throw new Error("Table resize control was not mounted");
    expect(resizeButton).toHaveTextContent("4 × 5");
    fireEvent.click(resizeButton);
    const resizePopover = await waitFor(() => {
      const mounted = container.querySelector<HTMLElement>(
        '[data-testid="table-resize-popover"]',
      );
      expect(mounted).toBeTruthy();
      return mounted!;
    });
    fireEvent.change(resizePopover.querySelector('input[aria-label="行数（含表头）"]')!, {
      target: { value: "3" },
    });
    fireEvent.change(resizePopover.querySelector('input[aria-label="列数"]')!, {
      target: { value: "4" },
    });
    fireEvent.click(
      resizePopover.querySelector(".visual-markdown-editor__table-size-apply")!,
    );
    await waitFor(() => expect(currentTable().querySelectorAll("tr")).toHaveLength(3));
    await waitFor(() =>
      expect(currentTable().querySelectorAll("tr:first-child th")).toHaveLength(4),
    );
    expect(currentTable().querySelector("th")?.style.textAlign).toBe("center");

    const proseMirror = container.querySelector<HTMLElement>(".ProseMirror");
    if (!proseMirror) throw new Error("Visual editor was not mounted");
    fireEvent.keyDown(proseMirror, { ctrlKey: true, key: "z" });
    await waitFor(() => expect(currentTable().querySelectorAll("tr")).toHaveLength(4));
    await waitFor(() =>
      expect(currentTable().querySelectorAll("tr:first-child th")).toHaveLength(5),
    );

    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    const actions = within(container);
    const addRow = actions.getByText("在下方添加行");
    const addColumn = actions.getByText("在右侧添加列");
    fireEvent.click(addRow);
    await waitFor(() => expect(currentTable().querySelectorAll("tr")).toHaveLength(5));
    fireEvent.click(addColumn);
    await waitFor(() =>
      expect(currentTable().querySelectorAll("tr:first-child th")).toHaveLength(6),
    );

    const addRowBeforeEvent = dispatchEditorCommand(editor, {
      command: "addRowBefore",
    });
    expect(addRowBeforeEvent.defaultPrevented).toBe(true);
    await waitFor(() => expect(currentTable().querySelectorAll("tr")).toHaveLength(6));
    const deleteRowEvent = dispatchEditorCommand(editor, { command: "deleteRow" });
    expect(deleteRowEvent.defaultPrevented).toBe(true);
    await waitFor(() => expect(currentTable().querySelectorAll("tr")).toHaveLength(5));

    const addColumnBeforeEvent = dispatchEditorCommand(editor, {
      command: "addColumnBefore",
    });
    expect(addColumnBeforeEvent.defaultPrevented).toBe(true);
    await waitFor(() =>
      expect(currentTable().querySelectorAll("tr:first-child th")).toHaveLength(7),
    );
    const deleteColumnEvent = dispatchEditorCommand(editor, {
      command: "deleteColumn",
    });
    expect(deleteColumnEvent.defaultPrevented).toBe(true);
    await waitFor(() =>
      expect(currentTable().querySelectorAll("tr:first-child th")).toHaveLength(6),
    );

    const deleteTableEvent = dispatchEditorCommand(editor, { command: "deleteTable" });
    expect(deleteTableEvent.defaultPrevented).toBe(true);
    await waitFor(() =>
      expect(container.querySelector(".workspace-table-scroll")).toBeNull(),
    );
  });

  it("keeps wide table columns readable and column widths out of Markdown", async () => {
    const onChange = vi.fn();
    const positionSpy = vi
      .spyOn(ProseMirrorEditorView.prototype, "posAtCoords")
      .mockReturnValue({ inside: 2, pos: 4 });
    try {
      const { container } = render(
        <VisualMarkdownEditor
          autofocus={false}
          documentId="/tmp/wide-table.md"
          onChange={onChange}
          value={[
            "| 阶段 | 时间 | 要求 | 负责人 | 状态 | 备注 |",
            "| --- | --- | --- | --- | --- | --- |",
            "| 闭卷起稿 | 15 分钟 | 不询问 AI、先写自己的答案 | 个人 | 进行中 | 保留完整证据 |",
          ].join("\n")}
        />,
      );

      const viewport = await waitFor(() => {
        const mounted = container.querySelector<HTMLElement>(".workspace-table-scroll");
        expect(mounted).toBeTruthy();
        return mounted!;
      });
      const table = viewport.querySelector<HTMLTableElement>("table");
      const firstCell = viewport.querySelector<HTMLTableCellElement>("th");
      if (!table || !firstCell) throw new Error("Resizable table cells were not mounted");
      const editorScroller = container.querySelector<HTMLElement>(
        ".visual-markdown-editor",
      );
      expect(getComputedStyle(viewport).overflowX).toBe("auto");
      expect(getComputedStyle(editorScroller!).overflowX).toBe("hidden");
      expect(getComputedStyle(table).tableLayout).toBe("fixed");
      expect(table.style.getPropertyValue("--default-cell-min-width")).toBe("120px");
      expect(table.style.minWidth).toBe(`${table.rows[0]!.cells.length * 120}px`);
      expect(getComputedStyle(firstCell).wordBreak).toBe("normal");
      expect(getComputedStyle(firstCell).overflowWrap).toBe("break-word");
      expect(getComputedStyle(firstCell.querySelector("p")!).marginTop).toBe("0px");
      expect(onChange).not.toHaveBeenCalled();

      Object.defineProperty(firstCell, "offsetWidth", {
        configurable: true,
        value: 152,
      });
      firstCell.getBoundingClientRect = () =>
        ({
          bottom: 40,
          height: 40,
          left: 0,
          right: 200,
          toJSON: () => ({}),
          top: 0,
          width: 200,
          x: 0,
          y: 0,
        }) as DOMRect;
      fireEvent.mouseMove(firstCell, { clientX: 198, clientY: 20 });
      const resizeHandle = await waitFor(() => {
        const mounted = firstCell.querySelector<HTMLElement>(".column-resize-handle");
        expect(mounted).toBeTruthy();
        return mounted!;
      });
      expect(getComputedStyle(resizeHandle).pointerEvents).toBe("auto");
      const mouseDown = fireEvent.mouseDown(firstCell, {
        button: 0,
        clientX: 200,
      });
      expect(mouseDown).toBe(false);
      dispatchDragMouseMove(window, 260);
      fireEvent.mouseUp(window, { button: 0, clientX: 260 });
      await waitFor(() =>
        expect(
          viewport.querySelector<HTMLTableCellElement>("th")?.getAttribute("data-colwidth"),
        ).toBe("212"),
      );
      expect(onChange).not.toHaveBeenCalled();
    } finally {
      positionSpy.mockRestore();
    }
  });

  it("preserves CommonMark image alt text after visual edits and opens the resolved image", async () => {
    const onChange = vi.fn();
    const onOpenVisual = vi.fn();
    const { container } = render(
      <VisualMarkdownEditor
        autofocus={false}
        documentId="/workspace/guide/current.md"
        onChange={onChange}
        onOpenVisual={onOpenVisual}
        value={["![架构图说明](../assets/flow.png)", "", "编辑这段正文。"].join("\n")}
      />,
    );

    const image = await waitFor(() => {
      const mounted = container.querySelector<HTMLImageElement>('img[alt="架构图说明"]');
      expect(mounted).toBeTruthy();
      return mounted!;
    });
    expect(image.getAttribute("src")).toBe("/workspace/assets/flow.png");
    expect(container.querySelector(".milkdown-image-block")).toBeNull();

    fireEvent.click(image);
    expect(onOpenVisual).toHaveBeenCalledWith({
      kind: "image",
      source: "/workspace/assets/flow.png",
      title: "架构图说明",
      reference: "../assets/flow.png",
      documentPath: "/workspace/guide/current.md",
      imageAlt: "架构图说明",
      imageTitle: "",
    });

    const paragraph = Array.from(
      container.querySelectorAll<HTMLElement>(".ProseMirror p"),
    ).find((element) => element.textContent?.includes("编辑这段正文"));
    if (!paragraph) throw new Error("Editable paragraph was not mounted");
    paragraph.textContent = "已编辑正文。";
    fireEvent.input(paragraph, { data: "已", inputType: "insertText" });

    await waitFor(() => expect(onChange).toHaveBeenCalled());
    const serialized = onChange.mock.calls.at(-1)?.[0] as string;
    expect(serialized).toContain("![架构图说明](../assets/flow.png)");
    expect(serialized).toContain("已编辑正文。");
  });

  it("edits the right-clicked image reference, not the caret target, and restores it with Undo", async () => {
    const findView = captureVisualViews();
    const onChange = vi.fn();
    const onOpenVisual = vi.fn();
    function Harness() {
      const context = useEditorContextMenu();
      return (
        <AppSettingsProvider storage={null}>
          <div
            onContextMenu={context.onContextMenu}
            onPointerDownCapture={context.onPointerDownCapture}
          >
            <VisualMarkdownEditor
              autofocus={false}
              documentId="/fixtures/guide.md"
              onChange={onChange}
              onOpenVisual={onOpenVisual}
              value={
                '![First](./first.png "First title")\n\n![Second](./second.png)\n\nCaret stays here.'
              }
            />
            <EditorContextMenu
              {...context.contextMenu}
              onClose={context.closeContextMenu}
            />
          </div>
        </AppSettingsProvider>
      );
    }
    const { container } = render(<Harness />);
    const view = await findView(container);
    const caret = visualTextPosition(view, "Caret stays here");
    act(() =>
      view.dispatch(
        view.state.tr.setSelection(TextSelection.create(view.state.doc, caret)),
      ),
    );
    const image = container.querySelector<HTMLImageElement>('img[alt="First"]')!;
    expect(getComputedStyle(image).userSelect).toBe("none");
    expect(onChange).not.toHaveBeenCalled();
    fireEvent(
      image,
      new MouseEvent("pointerdown", { bubbles: true, button: 0, ctrlKey: true }),
    );
    fireEvent.mouseDown(image, { button: 0, ctrlKey: true });
    fireEvent.contextMenu(image, { ctrlKey: true, clientX: 50, clientY: 60 });
    expect(view.state.selection.from).toBe(caret);
    expect(screen.queryByRole("menuitem", { name: "段落" })).toBeNull();
    fireEvent.click(screen.getByRole("menuitem", { name: "编辑图片引用…" }));
    const dialog = await screen.findByRole("dialog", { name: "编辑图片引用" });
    expect(onChange).not.toHaveBeenCalled();
    expect(onOpenVisual).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("textbox", { name: "图片地址" }), {
      target: { value: "../assets/updated.png" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: "替代文字" }), {
      target: { value: "新说明" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: "标题（可选）" }), {
      target: { value: "新标题" },
    });
    fireEvent.click(screen.getByRole("button", { name: "应用" }));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(onChange).toHaveBeenCalledOnce();
    expect(onChange.mock.calls.at(-1)?.[0]).toContain(
      '![新说明](../assets/updated.png "新标题")',
    );
    expect(onChange.mock.calls.at(-1)?.[0]).toContain("![Second](./second.png)");
    expect(view.state.selection.from).toBe(caret);
    act(() => expect(undo(view.state, view.dispatch)).toBe(true));
    expect(onChange.mock.calls.at(-1)?.[0]).toContain(
      '![First](./first.png "First title")',
    );
    act(() => expect(undo(view.state, view.dispatch)).toBe(false));
  });

  it("cancels image-reference editing without dirty, blocks unsafe addresses and rejects stale nodes", async () => {
    const findView = captureVisualViews();
    const onChange = vi.fn();
    const { container } = render(
      <VisualMarkdownEditor
        autofocus={false}
        documentId="/fixtures/image.md"
        locale="en-US"
        onChange={onChange}
        value='![Image](./before.png "Original")'
      />,
    );
    const view = await findView(container);
    const image = container.querySelector<HTMLImageElement>("img")!;
    const open = () => {
      expect(
        dispatchEditorCommand(view.dom, { command: "editImage", target: image })
          .defaultPrevented,
      ).toBe(true);
    };
    open();
    fireEvent.change(screen.getByRole("textbox", { name: "Image Address" }), {
      target: { value: "./cancelled.png" },
    });
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Image Address" }), {
      key: "Escape",
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
    open();
    const leakedShortcut = vi.fn();
    window.addEventListener("keydown", leakedShortcut);
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Image Address" }), {
      key: "w",
      metaKey: true,
    });
    window.removeEventListener("keydown", leakedShortcut);
    expect(leakedShortcut).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("textbox", { name: "Image Address" }), {
      target: { value: "javascript:alert(1)" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Embedded data is not supported");
    fireEvent.change(screen.getByRole("textbox", { name: "Image Address" }), {
      target: {
        value: "data:image/png;base64," + "A".repeat(LARGE_PASTE_TEXT_THRESHOLD + 1),
      },
    });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("textbox", { name: "Image Address" }), {
      target: { value: "./edited.png" },
    });
    let imagePosition = -1;
    view.state.doc.descendants((node, position) => {
      if (node.type.name === "image") imagePosition = position;
    });
    act(() =>
      view.dispatch(
        view.state.tr.setNodeMarkup(imagePosition, undefined, {
          ...view.state.doc.nodeAt(imagePosition)!.attrs,
          src: "./changed-elsewhere.png",
        }),
      ),
    );
    onChange.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(screen.getByRole("alert")).toHaveTextContent("image reference changed");
    expect(onChange).not.toHaveBeenCalled();
    expect(image.isConnected).toBe(false);
    expect(
      container.querySelector<HTMLImageElement>("img")!.dataset.visualImageReference,
    ).toBe("./changed-elsewhere.png");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  });

  it("persists a visual clipboard image before inserting a CommonMark image node", async () => {
    const onChange = vi.fn();
    const onImagePaste = vi.fn(async () => "![剪贴板截图](./assets/paste.png)");
    const { container } = render(
      <VisualMarkdownEditor
        autofocus={false}
        documentId="/workspace/current.md"
        onChange={onChange}
        onImagePaste={onImagePaste}
        value=""
      />,
    );

    const editor = await waitFor(() => {
      const mounted = container.querySelector<HTMLElement>(".ProseMirror");
      expect(mounted).toBeTruthy();
      return mounted!;
    });
    const paste = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(paste, "clipboardData", {
      value: {
        getData: () => "",
        items: [{ type: "image/png", getAsFile: () => new File(["png"], "paste.png") }],
      },
    });
    fireEvent(editor, paste);

    expect(paste.defaultPrevented).toBe(true);
    await waitFor(() => expect(onImagePaste).toHaveBeenCalledOnce());
    await waitFor(() =>
      expect(onChange).toHaveBeenLastCalledWith(
        expect.stringContaining("![剪贴板截图](./assets/paste.png)"),
      ),
    );
    expect(
      container.querySelector<HTMLImageElement>(
        'img[alt="剪贴板截图"][src="/workspace/assets/paste.png"]',
      ),
    ).toBeTruthy();
  });

  it.each([false, true])(
    "keeps the capture paste listener above a dirty empty paragraph after controlled rerenders (Strict Mode: %s)",
    async (strictMode) => {
      const findView = captureVisualViews();
      const onImagePaste = vi.fn<
        (
          selection: { from: number; to: number },
          kind?: import("./clipboardImage").ClipboardImagePasteKind,
        ) => Promise<string>
      >(async () => "![capture](./capture.png)");
      const onChange = vi.fn();
      function ControlledEditor({ revision }: { revision: number }) {
        const [value, setValue] = useState("seed");
        return (
          <VisualMarkdownEditor
            autofocus={false}
            documentId="/fixtures/capture-lifecycle.md"
            value={value}
            onChange={(next) => {
              setValue(next);
              onChange(next);
            }}
            onImagePaste={(selection, kind) => {
              void revision;
              return onImagePaste(selection, kind);
            }}
          />
        );
      }
      const { container, rerender } = render(<ControlledEditor revision={0} />, {
        wrapper: strictMode ? StrictMode : undefined,
      });
      const view = await findView(container);
      act(() => view.dispatch(view.state.tr.delete(1, 5)));
      expect(onChange).toHaveBeenCalledOnce();
      expect(view.state.doc.textContent).toBe("");
      rerender(<ControlledEditor revision={1} />);
      expect(container.querySelector(".ProseMirror")).toBe(view.dom);
      const scroller = container.querySelector(".visual-markdown-editor")!;
      const root = scroller.querySelector(".visual-markdown-editor__root")!;
      const paragraph = view.dom.querySelector<HTMLElement>("p")!;
      expect(root.contains(view.dom)).toBe(true);
      expect(scroller.contains(paragraph)).toBe(true);
      const key = new KeyboardEvent("keydown", {
        key: "v",
        metaKey: true,
        bubbles: true,
        cancelable: true,
      });
      fireEvent(paragraph, key);
      expect(key.defaultPrevented).toBe(false);
      const observedPaths: EventTarget[][] = [];
      const observe = (event: Event) => observedPaths.push(event.composedPath());
      const innerHandler = vi.fn();
      window.addEventListener("paste", observe, true);
      view.dom.addEventListener("paste", innerHandler);
      try {
        let paste!: Event;
        await act(async () => {
          paste = dispatchClipboardPaste(paragraph, { types: ["image/png"] });
        });
        expect(observedPaths).toHaveLength(1);
        expect(observedPaths[0]).toEqual(
          expect.arrayContaining([paragraph, view.dom, root, scroller]),
        );
        expect(paste.defaultPrevented).toBe(true);
        expect(onImagePaste).toHaveBeenCalledExactlyOnceWith({ from: 1, to: 1 }, "image");
        expect(innerHandler).not.toHaveBeenCalled();
        expect(view.dom.querySelector('img[alt="capture"]')).toBeTruthy();
        expect(onChange).toHaveBeenLastCalledWith(
          expect.stringContaining("![capture](./capture.png)"),
        );
      } finally {
        window.removeEventListener("paste", observe, true);
        view.dom.removeEventListener("paste", innerHandler);
      }
    },
  );

  it.each(["files", "types", "Files", "image-html", "empty-mime"])(
    "pastes visual screenshots with %s-only clipboard metadata after the host saves",
    async (representation) => {
      const findView = captureVisualViews();
      let finish!: (markdown: string) => void;
      const onChange = vi.fn();
      const onImagePaste = vi.fn(
        () => new Promise<string>((resolve) => (finish = resolve)),
      );
      const { container } = render(
        <VisualMarkdownEditor
          autofocus={false}
          documentId="/fixtures/capture.md"
          value="original"
          onChange={onChange}
          onImagePaste={onImagePaste}
        />,
      );
      const view = await findView(container);
      const original = view.state.doc;
      const event = dispatchClipboardPaste(
        view.dom,
        representation === "files"
          ? {
              files: [
                new File(["fixture"], "capture.png", { type: "image/png" }),
              ] as unknown as FileList,
            }
          : representation === "image-html"
            ? {
                types: ["image/png", "text/html", "text/plain"],
                getData: (type) =>
                  type === "text/html"
                    ? '<div><img src="file:///fixtures/capture.png"></div>'
                    : type === "text/plain"
                      ? "\n\uFFFC\n"
                      : "",
              }
            : representation === "empty-mime"
              ? {
                  types: ["image/png"],
                  items: [{ kind: "file", type: "" }] as unknown as DataTransferItemList,
                }
              : { types: representation === "types" ? ["image/tiff"] : ["Files"] },
      );
      expect(event.defaultPrevented).toBe(true);
      expect(onImagePaste).toHaveBeenCalledOnce();
      expect(onImagePaste).toHaveBeenLastCalledWith(
        expect.objectContaining({ from: expect.any(Number), to: expect.any(Number) }),
        representation === "Files" ? "native-fallback" : "image",
      );
      expect(onChange).not.toHaveBeenCalled();
      expect(view.state.doc).toBe(original);
      act(() => view.focus());
      expect(view.state.doc).toBe(original);
      await act(async () => finish("![test capture](./capture.png)"));
      expect(container.querySelector('img[alt="test capture"]')).toBeTruthy();
      expect(view.state.doc.firstChild?.firstChild?.type.name).toBe("image");
      expect(onChange).toHaveBeenLastCalledWith(
        expect.stringContaining("![test capture](./capture.png)"),
      );
      act(() => {
        undo(view.state, view.dispatch);
      });
      expect(view.state.doc.eq(original)).toBe(true);
    },
  );

  it("ignores a late screenshot after moving the visual insertion point", async () => {
    const find = captureVisualViews();
    const change = vi.fn();
    const error = vi.fn();
    let finish!: (markdown: string) => void;
    const { container } = render(
      <VisualMarkdownEditor
        documentId="move.md"
        value="original"
        onChange={change}
        onPasteError={error}
        onImagePaste={() =>
          new Promise((resolve) => {
            finish = resolve;
          })
        }
      />,
    );
    const view = await find(container);
    dispatchClipboardPaste(view.dom, { types: ["image/png"] });
    act(() =>
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 6))),
    );
    await act(async () => finish("![](./image.png)"));
    expect(error).toHaveBeenCalledOnce();
    expect(view.state.selection.from).toBe(6);
    expect(change).not.toHaveBeenCalled();
  });

  it("keeps mixed rich text paste normal and preserves visual text on image cancel or failure", async () => {
    const findView = captureVisualViews();
    const onChange = vi.fn();
    const onPasteError = vi.fn();
    const onImagePaste = vi.fn(async () => "");
    const { container } = render(
      <VisualMarkdownEditor
        autofocus={false}
        documentId="/fixtures/cancel.md"
        value="original"
        onChange={onChange}
        onImagePaste={onImagePaste}
        onPasteError={onPasteError}
      />,
    );
    const view = await findView(container);
    act(() =>
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 9))),
    );
    await act(async () => {
      dispatchClipboardPaste(view.dom, { types: ["image/png"] });
    });
    expect(view.state.doc.textContent).toBe("original");
    expect(onChange).not.toHaveBeenCalled();
    expect(onPasteError).not.toHaveBeenCalled();
    onImagePaste.mockRejectedValueOnce(new Error("disk full"));
    await act(async () => {
      dispatchClipboardPaste(view.dom, { types: ["image/tiff"] });
    });
    expect(view.state.doc.textContent).toBe("original");
    expect(onChange).not.toHaveBeenCalled();
    expect(onPasteError).toHaveBeenCalledWith("disk full");
    onImagePaste.mockClear();
    dispatchClipboardPaste(view.dom, {
      types: ["text/html", "text/plain", "image/png"],
      getData: (type) =>
        type === "text/html"
          ? "<p><strong>copied text</strong></p>"
          : type === "text/plain"
            ? "copied text"
            : "",
    });
    await waitFor(() => expect(view.state.doc.textContent).toContain("copied text"));
    expect(onImagePaste).not.toHaveBeenCalled();
  });

  it("rejects old visual paste positions after editing and discards results after a document switch", async () => {
    const findView = captureVisualViews();
    let finish!: (markdown: string) => void;
    const onImagePaste = () => new Promise<string>((resolve) => (finish = resolve));
    const onChange = vi.fn();
    const onPasteError = vi.fn();
    const { container, rerender } = render(
      <VisualMarkdownEditor
        autofocus={false}
        documentId="/fixtures/first.md"
        locale="en-US"
        value="old"
        onChange={onChange}
        onImagePaste={onImagePaste}
        onPasteError={onPasteError}
      />,
    );
    const view = await findView(container);
    dispatchClipboardPaste(view.dom, { types: ["image/png"] });
    act(() => view.dispatch(view.state.tr.insertText("new ", 1)));
    await act(async () => finish("![](./capture.png)"));
    expect(view.state.doc.textContent).toBe("new old");
    expect(container.querySelector("img")).toBeNull();
    expect(onPasteError).toHaveBeenCalledWith(expect.stringContaining("document changed"));
    onChange.mockClear();
    onPasteError.mockClear();
    dispatchClipboardPaste(view.dom, { types: ["image/png"] });
    rerender(
      <VisualMarkdownEditor
        autofocus={false}
        documentId="/fixtures/second.md"
        value="second"
        onChange={onChange}
        onImagePaste={onImagePaste}
        onPasteError={onPasteError}
      />,
    );
    await act(async () => finish("![](./capture.png)"));
    const newView = await findView(container);
    expect(newView.state.doc.textContent).toBe("second");
    expect(container.querySelector("img")).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
    expect(onPasteError).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    "inserts a saved image once after visual Save As initialization and supports Undo (Strict Mode: %s)",
    async (strictMode) => {
      const findView = captureVisualViews();
      const onChange = vi.fn();
      const onImageInsertConsumed = vi.fn();
      const request = {
        id: 1,
        documentId: "/fixtures/saved.md",
        editorMode: "visual" as const,
        markdown: "![capture](./capture.png)",
        expectedText: "original",
        selection: { from: 9, to: 9 },
      };
      const { container, rerender } = render(
        <VisualMarkdownEditor
          autofocus={false}
          documentId={request.documentId}
          value="original"
          onChange={onChange}
          imageInsertRequest={request}
          onImageInsertConsumed={onImageInsertConsumed}
        />,
        { wrapper: strictMode ? StrictMode : undefined },
      );
      const view = await findView(container);
      await waitFor(() => expect(onImageInsertConsumed).toHaveBeenCalledExactlyOnceWith(1));
      expect(container.querySelector('img[alt="capture"]')).toBeTruthy();
      const serialized = onChange.mock.lastCall?.[0] as string;
      rerender(
        <VisualMarkdownEditor
          autofocus={false}
          documentId={request.documentId}
          value={serialized}
          onChange={onChange}
          imageInsertRequest={{ ...request }}
          onImageInsertConsumed={onImageInsertConsumed}
        />,
      );
      expect(onImageInsertConsumed).toHaveBeenCalledTimes(1);
      act(() => {
        undo(view.state, view.dispatch);
      });
      expect(container.querySelector("img")).toBeNull();
      expect(view.state.doc.textContent).toBe("original");
      onChange.mockClear();
      rerender(
        <VisualMarkdownEditor
          autofocus={false}
          documentId={request.documentId}
          value="new edit"
          onChange={onChange}
          imageInsertRequest={{ ...request, id: 2 }}
          onImageInsertConsumed={onImageInsertConsumed}
        />,
      );
      expect(onImageInsertConsumed).toHaveBeenLastCalledWith(2);
      expect(view.state.doc.textContent).toBe("new edit");
      expect(container.querySelector("img")).toBeNull();
      expect(onChange).not.toHaveBeenCalled();
    },
  );

  it("rejects large embedded-image HTML before a visual paste transaction", async () => {
    const findView = captureVisualViews();
    const onChange = vi.fn();
    const onPasteRejected = vi.fn();
    const onImagePaste = vi.fn(async () => "![](./capture.png)");
    const { container } = render(
      <VisualMarkdownEditor
        autofocus={false}
        documentId="/fixtures/html.md"
        value="original"
        onChange={onChange}
        onImagePaste={onImagePaste}
        onPasteRejected={onPasteRejected}
      />,
    );
    const view = await findView(container);
    const original = view.state.doc;
    const event = dispatchClipboardPaste(view.dom, {
      types: ["text/html", "image/png"],
      getData: (type) =>
        type === "text/html"
          ? '<img src="data:image/png;base64,' +
            "A".repeat(LARGE_PASTE_TEXT_THRESHOLD + 1) +
            '">'
          : "",
    });
    expect(event.defaultPrevented).toBe(true);
    expect(view.state.doc).toBe(original);
    expect(onPasteRejected).toHaveBeenCalledOnce();
    expect(onImagePaste).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
  });

  it.each(["source", "visual"] as const)(
    "discards a queued %s image insertion when the surface changes before initialization finishes",
    async (editorMode) => {
      const frames = new Map<number, FrameRequestCallback>();
      let nextFrame = 0;
      vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
        frames.set(++nextFrame, callback);
        return nextFrame;
      });
      vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
        frames.delete(id);
      });
      const flushFrame = () => {
        for (const id of [...frames.keys()]) {
          const callback = frames.get(id);
          frames.delete(id);
          callback?.(performance.now());
        }
      };
      const creations: ReturnType<Editor["create"]>[] = [];
      const make = Editor.make;
      vi.spyOn(Editor, "make").mockImplementation(() => {
        const editor = make();
        const create = editor.create;
        vi.spyOn(editor, "create").mockImplementation(() => {
          const creation = create();
          creations.push(creation);
          return creation;
        });
        return editor;
      });
      const onChange = vi.fn();
      const onImageInsertConsumed = vi.fn();
      const request = {
        id: 1,
        documentId: "/fixtures/saved.md",
        editorMode,
        markdown: "![capture](./capture.png)",
        expectedText: "original",
        selection: { from: 2, to: 4 },
      };
      const props = {
        autofocus: false,
        documentId: request.documentId,
        mode: "normal" as const,
        value: request.expectedText,
        onChange,
        onImageInsertConsumed,
      };
      const { container, rerender } = render(
        <MarkdownEditor
          {...props}
          presentationMode={editorMode}
          imageInsertRequest={request}
        />,
      );
      await act(async () => {
        await Promise.all(creations);
      });
      expect(onImageInsertConsumed).not.toHaveBeenCalled();
      expect(onChange).not.toHaveBeenCalled();
      const nextMode = editorMode === "source" ? "visual" : "source";
      rerender(
        <MarkdownEditor
          {...props}
          presentationMode={nextMode}
          imageInsertRequest={request}
        />,
      );
      await act(async () => {
        await Promise.all(creations);
      });
      act(flushFrame);
      expect(onImageInsertConsumed).toHaveBeenCalledExactlyOnceWith(request.id);
      expect(onChange).not.toHaveBeenCalled();
      expect(container.querySelector("img")).toBeNull();
      expect(
        container.querySelector(nextMode === "visual" ? ".ProseMirror" : ".cm-content")
          ?.textContent,
      ).toBe("original");
      // The host removes a consumed request; returning to the original surface
      // must not replay its old ProseMirror/CodeMirror offsets.
      rerender(<MarkdownEditor {...props} presentationMode={editorMode} />);
      await act(async () => {
        await Promise.all(creations);
      });
      act(flushFrame);
      expect(onChange).not.toHaveBeenCalled();
      expect(onImageInsertConsumed).toHaveBeenCalledTimes(1);
      expect(container.querySelector("img")).toBeNull();
    },
  );

  it("preserves fenced-code selections for image and ambiguous empty pastes without a native read", async () => {
    const findView = captureVisualViews();
    const onChange = vi.fn();
    const onImagePaste = vi.fn(async () => "![capture](./capture.png)");
    const onPasteError = vi.fn();
    const { container } = render(
      <VisualMarkdownEditor
        autofocus={false}
        documentId="/fixtures/code.md"
        locale="en-US"
        value={"```text\nkeep the code\n```\n\nparagraph"}
        onChange={onChange}
        onImagePaste={onImagePaste}
        onPasteError={onPasteError}
      />,
    );
    const view = await findView(container);
    const code = await waitFor(() => {
      const element = container.querySelector<HTMLElement>(".cm-content");
      expect(element).toBeTruthy();
      return element!;
    });
    const codeView = CodeMirrorView.findFromDOM(code)!;
    act(() => codeView.dispatch({ selection: { anchor: 0, head: 4 } }));
    const codeSelection = codeView.state.selection.main;
    const codeText = codeView.state.doc.toString();
    const original = view.state.doc;
    const event = dispatchClipboardPaste(code, { types: ["image/png"] });
    expect(event.defaultPrevented).toBe(true);
    expect(onPasteError).toHaveBeenCalledExactlyOnceWith(
      "Move the cursor outside the code block to paste an image.",
    );
    expect(onImagePaste).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
    expect(view.state.doc).toBe(original);
    onPasteError.mockClear();
    const emptyEvent = dispatchClipboardPaste(code, { types: ["Files"] });
    expect(emptyEvent.defaultPrevented).toBe(true);
    expect(onPasteError).not.toHaveBeenCalled();
    expect(onImagePaste).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
    expect(view.state.doc).toBe(original);
    expect(codeView.state.doc.toString()).toBe(codeText);
    expect(codeView.state.selection.main).toEqual(codeSelection);
    dispatchClipboardPaste(code, {
      types: ["text/plain"],
      getData: (type) => (type === "text/plain" ? "edit" : ""),
    });
    expect(codeView.state.doc.toString()).toBe("edit the code");
    expect(onImagePaste).not.toHaveBeenCalled();
    expect(onPasteError).not.toHaveBeenCalled();
  }, 15_000);

  it("prepares local image scopes before loading and ignores stale source or destroyed-node results", async () => {
    const findView = captureVisualViews();
    const pending = new Map<string, (source: string) => void>();
    vi.spyOn(imageSources, "resolveMarkdownImageSource").mockImplementation(
      (_document, source) => `asset://localhost/${source}`,
    );
    const prepare = vi
      .spyOn(imageSources, "prepareMarkdownImageSource")
      .mockImplementation(
        (_document, source) =>
          new Promise<string>((resolve) => pending.set(source, resolve)),
      );
    const onChange = vi.fn();
    const { container, unmount } = render(
      <VisualMarkdownEditor
        autofocus={false}
        documentId="/fixtures/images.md"
        value="![test](./first.png)"
        onChange={onChange}
      />,
    );
    const view = await findView(container);
    const image = container.querySelector("img")!;
    expect(prepare).toHaveBeenCalledWith("/fixtures/images.md", "./first.png");
    expect(image.hasAttribute("src")).toBe(false);
    let position = -1;
    view.state.doc.descendants((node, offset) => {
      if (node.type.name === "image") position = offset;
    });
    act(() =>
      view.dispatch(
        view.state.tr.setNodeMarkup(position, undefined, {
          src: "./second.png",
          alt: "second",
          title: "",
        }),
      ),
    );
    const updated = container.querySelector("img")!;
    expect(updated.getAttribute("alt")).toBe("second");
    expect(updated.hasAttribute("src")).toBe(false);
    await act(async () => pending.get("./first.png")?.("asset://localhost/first.png"));
    expect(updated.hasAttribute("src")).toBe(false);
    await act(async () => pending.get("./second.png")?.("asset://localhost/second.png"));
    expect(updated.getAttribute("src")).toBe("asset://localhost/second.png");
    expect(updated.dataset.visualImageReference).toBe("./second.png");
    act(() =>
      view.dispatch(
        view.state.tr.setNodeMarkup(position, undefined, {
          src: "./third.png",
          alt: "third",
          title: "",
        }),
      ),
    );
    const thirdImage = container.querySelector("img")!;
    expect(thirdImage.hasAttribute("src")).toBe(false);
    unmount();
    await act(async () => pending.get("./third.png")?.("asset://localhost/third.png"));
    expect(thirdImage.hasAttribute("src")).toBe(false);
  });

  it("uses a localized light code-block theme with persistent controls and an unclipped picker", async () => {
    const { container } = render(
      <VisualMarkdownEditor
        autofocus={false}
        documentId="/tmp/code.md"
        onChange={vi.fn()}
        value={["```", "const answer = 42;", "", "console.log(answer);", "```"].join("\n")}
      />,
    );

    const codeMirror = await waitFor(() => {
      const mounted = container.querySelector<HTMLElement>(
        ".milkdown-code-block .cm-editor",
      );
      expect(mounted).toBeTruthy();
      return mounted!;
    });
    const view = CodeMirrorView.findFromDOM(codeMirror);
    if (!view) throw new Error("CodeMirror code-block view was not found");
    expect(view.state.facet(CodeMirrorView.darkTheme)).toBe(false);
    const gutters = codeMirror.querySelector<HTMLElement>(".cm-gutters");
    const activeGutter = codeMirror.querySelector<HTMLElement>(".cm-activeLineGutter");
    expect(gutters).toBeTruthy();
    expect(getComputedStyle(gutters!).display).not.toBe("none");
    expect(activeGutter).toBeTruthy();
    expect(getComputedStyle(activeGutter!).backgroundColor).toBe("rgba(0, 0, 0, 0)");

    view.focus();
    view.dispatch({ selection: { anchor: 0, head: 5 } });
    expect(getComputedStyle(activeGutter!).backgroundColor).toBe(
      "var(--code-active-gutter)",
    );
    expect(view.state.selection.main).toMatchObject({ from: 0, to: 5 });
    const selectionLayer = codeMirror.querySelector<HTMLElement>(".cm-selectionLayer");
    if (!selectionLayer) throw new Error("CodeMirror selection layer was not mounted");
    const selection = document.createElement("div");
    selection.className = "cm-selectionBackground";
    selectionLayer.append(selection);
    const activeLine = codeMirror.querySelector<HTMLElement>(".cm-activeLine");
    expect(activeLine).toBeTruthy();
    expect(getComputedStyle(selection).backgroundColor).toBe("var(--selection)");
    expect(getComputedStyle(activeLine!).backgroundColor).toBe("var(--code-active-line)");

    const codeBlock = codeMirror.closest<HTMLElement>(".milkdown-code-block");
    const copyButton = codeBlock?.querySelector<HTMLButtonElement>(".copy-button");
    const languageButton = codeBlock?.querySelector<HTMLButtonElement>(".language-button");
    if (!codeBlock || !copyButton || !languageButton) {
      throw new Error("Code-block controls were not mounted");
    }
    expect(copyButton).toHaveTextContent("复制");
    expect(getComputedStyle(copyButton).opacity).toBe("1");
    const writeText = vi.fn(async () => undefined);
    const originalClipboard = navigator.clipboard;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    fireEvent.click(copyButton);
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith("const answer = 42;\n\nconsole.log(answer);"),
    );
    await waitFor(() => expect(copyButton).toHaveAttribute("data-copy-result", "已复制"));
    expect(view.state.selection.main).toMatchObject({ from: 0, to: 5 });
    writeText.mockRejectedValueOnce(new Error("denied"));
    fireEvent.click(copyButton);
    await waitFor(() => expect(copyButton).toHaveAttribute("data-copy-result", "复制失败"));
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: originalClipboard,
    });
    await waitFor(() => expect(languageButton).toHaveTextContent("纯文本"));
    expect(getComputedStyle(codeBlock).overflow).toBe("visible");

    fireEvent.click(languageButton);
    const search = await waitFor(() => {
      const mounted = codeBlock.querySelector<HTMLInputElement>(
        'input[placeholder="搜索代码语言"]',
      );
      expect(mounted).toBeTruthy();
      return mounted!;
    });
    const languageList = codeBlock.querySelector<HTMLElement>(".language-list");
    expect(languageList).toBeTruthy();
    expect(getComputedStyle(languageList!).overflowY).toBe("auto");

    fireEvent.input(search, { target: { value: "not-a-real-language-value" } });
    await waitFor(() =>
      expect(codeBlock.querySelector(".language-list-item.no-result")).toHaveTextContent(
        "未找到匹配语言",
      ),
    );
  }, 15_000);

  it.each([
    ["zh-CN", "编辑公式源码", "隐藏公式源码"],
    ["en-US", "Edit formula source", "Hide formula source"],
  ] as const)(
    "labels formula source controls in %s without editing",
    async (locale, edit, hide) => {
      const onChange = vi.fn();
      const { container } = render(
        <VisualMarkdownEditor
          autofocus={false}
          documentId="/fixture/equation.md"
          locale={locale}
          onChange={onChange}
          value={"$$\nx^2\n$$\n"}
        />,
      );
      const button = () =>
        container.querySelector<HTMLButtonElement>(".preview-toggle-button");
      await waitFor(() => expect(button()).toHaveTextContent(edit));
      fireEvent.click(button()!);
      await waitFor(() => expect(button()).toHaveTextContent(hide));
      expect(onChange).not.toHaveBeenCalled();
    },
  );

  it("localizes English code controls and honors code layout preferences", async () => {
    const onChange = vi.fn();
    const { container } = render(
      <VisualMarkdownEditor
        autofocus={false}
        codeWrap
        documentId="/tmp/code-en.md"
        locale="en-US"
        onChange={onChange}
        showCodeLineNumbers={false}
        value={["```mermaid", "flowchart LR", "  A --> B", "```"].join("\n")}
      />,
    );

    const root = container.querySelector<HTMLElement>(".visual-markdown-editor");
    expect(root).toHaveAttribute("aria-label", "Markdown visual editor");
    expect(root).toHaveAttribute("data-code-line-numbers", "false");
    expect(root).toHaveAttribute("data-code-wrap", "true");

    const codeMirror = await waitFor(() => {
      const mounted = container.querySelector<HTMLElement>(
        ".milkdown-code-block .cm-editor",
      );
      expect(mounted).toBeTruthy();
      return mounted!;
    });
    expect(onChange).not.toHaveBeenCalled();
    const copyButton = container.querySelector<HTMLButtonElement>(".copy-button");
    const languageButton = container.querySelector<HTMLButtonElement>(".language-button");
    expect(copyButton).toHaveTextContent("Copy");
    const previewToggle = await waitFor(() => {
      const mounted = container.querySelector<HTMLButtonElement>(".preview-toggle-button");
      expect(mounted).toBeTruthy();
      return mounted!;
    });
    expect(previewToggle).toHaveTextContent("Edit diagram source");
    expect(languageButton).toBeDisabled();
    expect(
      container.querySelector(".tools-button-group .visual-mermaid-preview__open"),
    ).toHaveAttribute("aria-label", "Zoom diagram");
    fireEvent.click(previewToggle);
    await waitFor(() => {
      expect(container.querySelector(".preview-label")).toHaveTextContent("Preview");
      expect(previewToggle).toHaveTextContent("Hide diagram source");
    });
    expect(onChange).not.toHaveBeenCalled();
    expect(languageButton).toBeDisabled();
    languageButton?.click();
    expect(container.querySelector(".language-picker input")).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
    expect(
      getComputedStyle(codeMirror.querySelector(".cm-content")! as Element).whiteSpace,
    ).toBe("break-spaces");
    expect(
      getComputedStyle(codeMirror.querySelector(".cm-gutters")! as Element).display,
    ).toBe("none");
    expect(onChange).not.toHaveBeenCalled();

    const codeView = CodeMirrorView.findFromDOM(codeMirror);
    if (!codeView) throw new Error("CodeMirror code-block view was not found");
    codeView.focus();
    codeView.dispatch({
      changes: {
        from: codeView.state.doc.length,
        insert: "\n  B --> C",
      },
    });
    await waitFor(() => expect(onChange).toHaveBeenCalledOnce());
    const editedMarkdown = onChange.mock.calls[0]?.[0] as string;
    expect(editedMarkdown).toContain("B --> C");
    expect(editedMarkdown).not.toContain("<br />");
  }, 15_000);

  it("completes a typed code-fence language with keyboard selection without polluting history", async () => {
    const onChange = vi.fn();
    const { container } = render(
      <VisualMarkdownEditor
        autofocus={false}
        documentId="/tmp/fence-hint.md"
        onChange={onChange}
        value="正文"
      />,
    );

    const paragraph = await waitFor(() => {
      const mounted = container.querySelector<HTMLElement>(".ProseMirror p");
      expect(mounted).toBeTruthy();
      return mounted!;
    });
    paragraph.focus();
    paragraph.textContent = "```p";
    const browserSelection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(paragraph);
    range.collapse(false);
    browserSelection?.removeAllRanges();
    browserSelection?.addRange(range);
    fireEvent.input(paragraph, { data: "p", inputType: "insertText" });

    const completion = await waitFor(() => {
      const mounted = container.querySelector<HTMLElement>(
        '[data-testid="code-fence-completion"]',
      );
      expect(mounted).toBeTruthy();
      return mounted!;
    });
    expect(completion).toHaveTextContent("python");
    expect(completion).toHaveTextContent("php");
    expect(completion).toHaveTextContent("perl");
    expect(completion).toHaveTextContent("pascal");
    expect(completion).toHaveTextContent("Enter/Tab 创建");
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    const changeCount = onChange.mock.calls.length;
    await new Promise((resolve) => window.setTimeout(resolve, 40));
    expect(onChange).toHaveBeenCalledTimes(changeCount);

    fireEvent.keyDown(paragraph, { key: "ArrowDown", keyCode: 229 });
    expect(completion.querySelector('[data-selected="true"]')).toHaveTextContent("python");
    fireEvent.keyDown(paragraph, { key: "ArrowDown" });
    expect(completion.querySelector('[data-selected="true"]')).toHaveTextContent("php");
    fireEvent.keyDown(paragraph, { key: "Enter" });

    await waitFor(() =>
      expect(container.querySelector(".milkdown-code-block .cm-editor")).toBeTruthy(),
    );
    await waitFor(() =>
      expect(onChange).toHaveBeenLastCalledWith(expect.stringContaining("```php")),
    );
    expect(container.querySelector('[data-testid="code-fence-completion"]')).toBeNull();

    const editor = container.querySelector<HTMLElement>(".ProseMirror");
    if (!editor) throw new Error("Visual Markdown editor was not mounted");
    fireEvent.keyDown(editor, { key: "z", metaKey: true });
    await waitFor(() =>
      expect(onChange).toHaveBeenLastCalledWith(expect.stringContaining("```p")),
    );
    const keyboard = render(
      <VisualMarkdownEditor
        autofocus={false}
        documentId="/tmp/fence-keyboard.md"
        onChange={vi.fn()}
        value="正文"
      />,
    );
    const keyboardParagraph = await waitFor(() => {
      const mounted = keyboard.container.querySelector<HTMLElement>(".ProseMirror p");
      expect(mounted).toBeTruthy();
      return mounted!;
    });
    keyboardParagraph.focus();
    keyboardParagraph.textContent = "```p";
    const keyboardSelection = window.getSelection();
    const keyboardRange = document.createRange();
    keyboardRange.selectNodeContents(keyboardParagraph);
    keyboardRange.collapse(false);
    keyboardSelection?.removeAllRanges();
    keyboardSelection?.addRange(keyboardRange);
    fireEvent.input(keyboardParagraph, { data: "p", inputType: "insertText" });
    await waitFor(() =>
      expect(
        keyboard.container.querySelector('[data-testid="code-fence-completion"]'),
      ).toBeTruthy(),
    );
    fireEvent.keyDown(keyboardParagraph, { key: "Escape" });
    expect(
      keyboard.container.querySelector('[data-testid="code-fence-completion"]'),
    ).toBeNull();

    keyboardParagraph.textContent = "```py";
    const changedRange = document.createRange();
    changedRange.selectNodeContents(keyboardParagraph);
    changedRange.collapse(false);
    keyboardSelection?.removeAllRanges();
    keyboardSelection?.addRange(changedRange);
    fireEvent.input(keyboardParagraph, { data: "y", inputType: "insertText" });
    await waitFor(() =>
      expect(
        keyboard.container.querySelector('[data-testid="code-fence-completion"]'),
      ).toHaveTextContent("python"),
    );
    fireEvent.keyDown(keyboardParagraph, { key: "Tab" });
    await waitFor(() =>
      expect(
        keyboard.container.querySelector(".milkdown-code-block .language-button"),
      ).toHaveTextContent("python"),
    );

    const disabled = render(
      <VisualMarkdownEditor
        autofocus={false}
        documentId="/tmp/fence-hint-disabled.md"
        onChange={vi.fn()}
        showTypingHints={false}
        value="正文"
      />,
    );
    const disabledParagraph = await waitFor(() => {
      const mounted = disabled.container.querySelector<HTMLElement>(".ProseMirror p");
      expect(mounted).toBeTruthy();
      return mounted!;
    });
    disabledParagraph.textContent = "```py";
    fireEvent.input(disabledParagraph, { data: "y", inputType: "insertText" });
    await new Promise((resolve) => window.setTimeout(resolve, 40));
    expect(
      disabled.container.querySelector('[data-testid="code-fence-completion"]'),
    ).toBeNull();
  }, 15_000);

  it("does not replay a mounted list's old selection over new input", async () => {
    const find = captureVisualViews();
    const change = vi.fn();
    const { container } = render(
      <VisualMarkdownEditor
        autofocus={false}
        documentId="/fixture/list.md"
        value={"- 甲\n  - 乙\n\n末段"}
        onChange={change}
      />,
    );
    const view = await find(container);
    const { doc } = view.state;
    const end = visualTextPosition(view, "末段") + 2;
    act(() => {
      view.dispatch(view.state.tr.insert(0, doc.firstChild!));
      const pos = end + doc.firstChild!.nodeSize;
      view.dispatch(
        view.state.tr
          .setSelection(TextSelection.create(view.state.doc, pos))
          .insertText("输入"),
      );
    });
    const position = view.state.selection.head;
    await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
    expect(view.state.selection.head).toBe(position);
    expect(view.state.selection.$head.parent.textContent).toBe("末段输入");
    expect(change.mock.lastCall?.[0]).toContain("末段输入");
  });

  it("aligns ordered and unordered list labels with the first text line", async () => {
    const { container } = render(
      <VisualMarkdownEditor
        autofocus={false}
        documentId="/tmp/lists.md"
        onChange={vi.fn()}
        value={["1. 第一项", "2. 第二项", "", "- 无序项目的正文会自然换行"].join("\n")}
      />,
    );

    const listItem = await waitFor(() => {
      const mounted = container.querySelector<HTMLElement>(
        ".milkdown-list-item-block > .list-item",
      );
      expect(mounted).toBeTruthy();
      return mounted!;
    });
    const labelWrapper = listItem.querySelector<HTMLElement>(".label-wrapper");
    const label = listItem.querySelector<HTMLElement>(".label");
    const firstParagraph = listItem.querySelector<HTMLElement>(".children p");
    if (!labelWrapper || !label || !firstParagraph) {
      throw new Error("Structured list item was not mounted");
    }
    expect(getComputedStyle(listItem).alignItems).toBe("flex-start");
    expect(getComputedStyle(label).paddingTop).toBe("0px");
    expect(getComputedStyle(firstParagraph).marginTop).toBe("0px");
    expect(getComputedStyle(labelWrapper).flexGrow).toBe("0");
  });
});
