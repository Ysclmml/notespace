import {
  collectionPlan,
  inspectImages,
  updateImages,
} from "../image-actions/imageInventory";
import { DemoDesktopAdapter } from "../../infrastructure/tauri/desktopAdapter";
import * as references from "./referenceSpelling";
import { appendExcerpt } from "../reading-marks/appendExcerpt";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { undo as undoSource, redo as redoSource } from "@codemirror/commands";
import { EditorView as SourceView } from "@codemirror/view";
import { Editor, parserCtx } from "@milkdown/kit/core";
import { undo as undoVisual, redo as redoVisual } from "@milkdown/kit/prose/history";
import { EditorView as VisualView } from "@milkdown/kit/prose/view";
import { useState } from "react";
import { beforeAll, expect, it, vi } from "vitest";
import * as surfaces from "./editorSurface";
import { MarkdownEditor } from "./MarkdownEditor";
import { sourceParagraphChange } from "./sourceParagraphChange";
import { VisualMarkdownSerializer } from "./visualMarkdownSerializer";
import { TabHistoryCache } from "./tabHistory";
import {
  installCodeMirrorDomMeasurementStubs,
  installImmediateIntersectionObserverStub,
} from "./spike/domTestSupport";

beforeAll(() => {
  installCodeMirrorDomMeasurementStubs();
  installImmediateIntersectionObserverStub();
});

function captureVisualViews() {
  const views = new Set<VisualView>();
  const update = VisualView.prototype.updateState;
  vi.spyOn(VisualView.prototype, "updateState").mockImplementation(function (
    this: VisualView,
    state,
  ) {
    update.call(this, state);
    views.add(this);
  });
  return (container: HTMLElement) =>
    [...views].find((view) => view.dom === container.querySelector(".ProseMirror"));
}

it.each(["source", "visual"] as const)(
  "collects existing %s images as one guarded edit with exact undo",
  async (mode) => {
    const capture = captureVisualViews();
    const path = "/samples/a.md";
    const original =
      '---\r\ntitle: 例子\r\n---\r\n\r\n正文 ![甲](old.png "title")\r\n\r\n![乙](old.png#图)\r\n\r\n[甲](old.png)\r\n';
    let text = original;
    const { container } = render(
      <MarkdownEditor
        value={text}
        documentId={path}
        mode="normal"
        presentationMode={mode}
        autofocus={false}
        onChange={(v) => {
          text = v;
        }}
      />,
    );
    const note = { path, text };
    const { images } = await inspectImages(
      note,
      [],
      new DemoDesktopAdapter(),
      new AbortController().signal,
    );
    const plan = collectionPlan(note, images, ["img/new.png"]);
    await waitFor(() => expect(updateImages(container, mode, plan, false)).toBe(true));
    if (mode === "visual") await waitFor(() => expect(capture(container)).toBeDefined());
    const visual = mode === "visual" ? capture(container) : undefined;
    const source =
      mode === "source"
        ? SourceView.findFromDOM(container.querySelector<HTMLElement>(".cm-editor")!)!
        : null;
    const before = visual?.state.selection.from ?? source?.state.selection.main.from;
    expect(updateImages(container, mode, { ...plan, text: "stale" }, true)).toBe(false);
    expect(text).toBe(original);
    act(() => expect(updateImages(container, mode, plan, true)).toBe(true));
    expect(text).toBe(plan.after);
    expect(visual?.state.selection.from ?? source?.state.selection.main.from).toBe(before);
    act(() => {
      if (source) undoSource(source);
      else undoVisual(visual!.state, visual!.dispatch);
    });
    expect(text).toBe(original);
    act(() => {
      if (source) redoSource(source);
      else redoVisual(visual!.state, visual!.dispatch);
    });
    expect(text).toBe(plan.after);
  },
);

it.each(["source", "visual"] as const)(
  "restores %s history after destroying two tab views and redoing a deletion",
  async (mode) => {
    const capture = captureVisualViews();
    const history = new TabHistoryCache();
    const scope = history.forTab("a", 1);
    const original = "---\r\ntitle: 笔记\r\n---\r\n\r\n**中文**\r\n\r\nsecond";
    let text = original;
    const editor = () => (
      <MarkdownEditor
        historySlot={scope}
        autofocus={false}
        documentId="/a.md"
        editorKey={1}
        instanceId="a"
        mode="normal"
        presentationMode={mode}
        value={text}
        onChange={(v) => {
          text = v;
        }}
      />
    );
    const { container, rerender } = render(editor());
    async function getView() {
      await waitFor(() =>
        expect(
          mode === "visual" ? capture(container) : container.querySelector(".cm-editor"),
        ).toBeTruthy(),
      );
      await act(async () => new Promise<void>((r) => requestAnimationFrame(() => r())));
      return mode === "visual"
        ? capture(container)!
        : SourceView.findFromDOM(container.querySelector<HTMLElement>(".cm-editor")!)!;
    }
    const first = await getView();
    act(() => {
      if (first instanceof SourceView) {
        const from = first.state.doc.toString().indexOf("中文");
        first.dispatch({ changes: { from, to: from + 2, insert: "改写" } });
      } else first.dispatch(first.state.tr.insertText("改写", 1, 3));
    });
    expect(text).toContain("改写");
    const changed = text;
    async function cycle() {
      rerender(<div>B</div>);
      rerender(editor());
      return getView();
    }
    const after = await cycle();
    expect(after).not.toBe(first);
    expect(text).toBe(changed);
    act(() =>
      expect(
        after instanceof SourceView
          ? undoSource(after)
          : undoVisual(after.state, after.dispatch),
      ).toBe(true),
    );
    expect(text).toBe(original);
    const returned = await cycle();
    act(() =>
      expect(
        returned instanceof SourceView
          ? redoSource(returned)
          : redoVisual(returned.state, returned.dispatch),
      ).toBe(true),
    );
    expect(text).toBe(changed);
    rerender(<div>B</div>);
    text = "新文件\n";
    rerender(editor());
    const external = await getView();
    act(() =>
      expect(
        external instanceof SourceView
          ? undoSource(external)
          : undoVisual(external.state, external.dispatch),
      ).toBe(false),
    );
    expect(text).toBe("新文件\n");
  },
);

function Harness({
  initialMode = "source",
  initialValue = "first\n\nsecond\n",
  findRequest,
  onImagePaste,
}: {
  initialMode?: "source" | "visual";
  initialValue?: string;
  findRequest?: number;
  onImagePaste?: () => Promise<string>;
}) {
  const [mode, setMode] = useState(initialMode);
  const [documentId, setDocumentId] = useState("/fixtures/history.md");
  const [value, setValue] = useState(initialValue);
  return (
    <>
      <button onClick={() => setMode(mode === "source" ? "visual" : "source")}>
        Toggle
      </button>
      <output>{value}</output>
      <button onClick={() => setDocumentId("/renamed/review.md")}>Rename</button>
      <button onClick={() => setValue("REMOTE\n\nsecond\n")}>External</button>
      <MarkdownEditor
        autofocus={false}
        documentId={documentId}
        instanceId="same"
        editorKey={1}
        mode="normal"
        presentationMode={mode}
        value={value}
        onChange={setValue}
        findRequest={findRequest}
        onImagePaste={onImagePaste}
      />
    </>
  );
}

it.each(["source", "visual"] as const)(
  "retains %s Undo/Redo when renamed while the surface is hidden",
  async (initialMode) => {
    const findVisual = captureVisualViews();
    const { container, getByText, unmount } = render(<Harness initialMode={initialMode} />);
    await waitFor(() =>
      expect(
        initialMode === "visual"
          ? findVisual(container)
          : container.querySelector(".cm-editor"),
      ).toBeTruthy(),
    );
    // Wait for the first view snapshot before beginning the actual editing step.
    await act(
      async () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
    );
    const initial =
      initialMode === "source"
        ? SourceView.findFromDOM(container.querySelector<HTMLElement>(".cm-editor")!)!
        : findVisual(container)!;
    act(() => {
      if (initial instanceof SourceView)
        initial.dispatch({ changes: { from: 0, insert: "new " } });
      else initial.dispatch(initial.state.tr.insertText("new ", 1));
    });
    expect(container.querySelector("output")).toHaveTextContent("new first");
    fireEvent.click(getByText("Toggle"));
    await waitFor(() =>
      expect(
        initialMode === "source"
          ? findVisual(container)
          : container.querySelector(".cm-editor"),
      ).toBeTruthy(),
    );
    fireEvent.click(getByText("Rename"));
    fireEvent.click(getByText("Toggle"));
    const returned =
      initialMode === "source"
        ? SourceView.findFromDOM(container.querySelector<HTMLElement>(".cm-editor")!)!
        : findVisual(container)!;
    expect(returned).toBe(initial);
    act(() =>
      expect(
        returned instanceof SourceView
          ? undoSource(returned)
          : undoVisual(returned.state, returned.dispatch),
      ).toBe(true),
    );
    expect(container.querySelector("output")).not.toHaveTextContent("new first");
    act(() =>
      expect(
        returned instanceof SourceView
          ? redoSource(returned)
          : redoVisual(returned.state, returned.dispatch),
      ).toBe(true),
    );
    expect(container.querySelector("output")).toHaveTextContent("new first");
    const destroy = vi.spyOn(initial, "destroy");
    unmount();
    await waitFor(() => expect(destroy).toHaveBeenCalledOnce());
  },
);

it("parses only verified inline changes and matches full Milkdown on repeated paragraphs", async () => {
  let editor!: Editor;
  const make = Editor.make;
  vi.spyOn(Editor, "make").mockImplementation(() => (editor = make()));
  const find = captureVisualViews();
  const header = "\uFEFF---\ntitle: 测试\n---\n\n";
  const body = "相同段落\n\n相同段落\n\n相同段落\n\n" + "尾".repeat(24000) + "\n";
  const { container, getByText } = render(
    <Harness initialMode="visual" initialValue={header + body} />,
  );
  await waitFor(() => expect(find(container)).toBeTruthy());
  await act(
    async () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
  );
  const view = find(container)!;
  const original = view.state.doc;
  expect(view.dom).not.toHaveAttribute("spellcheck", "false");
  const parse = editor.action((ctx) => ctx.get(parserCtx));
  const measured = vi.fn(parse);
  editor.action((ctx) => ctx.set(parserCtx, measured));
  const toggle = () => fireEvent.click(getByText("Toggle"));
  toggle();
  const source = SourceView.findFromDOM(
    container.querySelector<HTMLElement>(".cm-editor")!,
  )!;
  for (const [number, insert] of [
    [7, "相同**中文**段落"],
    [7, "相同~~中文~~与 *强调* 和 `x`"],
    [9, "[链接](a.md) 和 $x$"],
  ] as const) {
    const line = source.state.doc.line(number);
    act(() => source.dispatch({ changes: { from: line.from, to: line.to, insert } }));
    const expected = source.state.doc.toString();
    expect(expected.startsWith(header)).toBe(true);
    toggle();
    expect(view.state.doc.eq(parse(expected.slice(header.length)))).toBe(true);
    expect(view.state.doc.firstChild).toBe(original.firstChild);
    expect(view.state.doc.lastChild).toBe(original.lastChild);
    expect(undoVisual(view.state)).toBe(false);
    toggle();
    expect(source.state.doc.toString()).toBe(expected);
  }
  expect(measured.mock.calls.length).toBeGreaterThan(0);
  for (const [input] of measured.mock.calls) expect(input.length).toBeLessThan(80);
  act(() => {
    for (let i = 0; i < 3 && undoSource(source); i++) {
      /* source edits may be grouped */
    }
  });
  toggle();
  expect(view.state.doc.eq(original)).toBe(true);
  expect(container.querySelector("output")!.textContent).toBe(header + body);

  const prefix = "- 甲\n- 乙\n\n|标题|内容|\n|---|---|\n|甲|乙|\n\n```js\nlog()\n```\n\n";
  const beforeMixed = prefix + "相同段落\n\n相同段落";
  const afterMixed = prefix + "相同段落\n\n**相同**段落二";
  const next = sourceParagraphChange(parse(beforeMixed), beforeMixed, afterMixed, parse);
  expect(next?.document?.eq(parse(afterMixed))).toBe(true);

  const rich =
    Array.from(
      { length: 6 },
      (_, i) => "读者 **段落" + i + "** 小结 [参考](./其他.md)",
    ).join("\n\n") + "\n\n";
  for (const [oldText, newText] of [
    ["原来文字", "原**新**文字"],
    ["原来文字", "原来甲段\n\n乙段文字"],
    ["段一\n\n段二", "段一和段二"],
    ["原段\n\n旧段", "甲段\n\n**乙**段\n\n终段"],
  ] as const) {
    const before = rich + oldText + "\n\n## 尾部\n\n末段";
    const after = rich + newText + "\n\n## 尾部\n\n末段";
    const doc = parse(before);
    const local = vi.fn(parse);
    const edit = sourceParagraphChange(doc, before, after, local);
    expect(edit?.document?.eq(parse(after)), newText).toBe(true);
    expect(local.mock.calls.length).toBeLessThanOrEqual(3);
    expect(local.mock.calls.every(([text]) => !text.includes("尾部"))).toBe(true);
    local.mockClear();
    expect(
      sourceParagraphChange(doc, before, after, local)?.document?.eq(parse(after)),
    ).toBe(true);
    expect(local.mock.calls.every(([text]) => !text.includes("读者"))).toBe(true);
  }

  for (const [before, after] of [
    ["原文", "## 标题"],
    ["原文", "> 引用"],
    ["原文", "- 列表"],
    ["原文", "$$"],
    ["原文", "<div>"],
    ["原文", "标题\n==="],
    ["原文", "甲\n\n> 引用"],
    ["原文", "甲\n\n[别名]: 目标"],
    ["原文", "甲\n\n~~~\n乙"],
    ["首段\n\n- 旧列表", "首段和新段"],
    ["原文", "[定义]: url"],
    ["原文\n\n[名]: a", "[名]\n\n[名]: a"],
    ["原文\n后续", "**原文**\n后续"],
    ["```\n\n原文\n\n```", "```\n\n**原文**\n\n```"],
    ["|标题|\n|---|\n|原文|", "|标题|\n|---|\n|**原文**|"],
  ] as const) {
    expect(
      sourceParagraphChange(parse(before), before, after, parse),
      after,
    ).toBeUndefined();
  }
});

it("keeps a visual insertion undoable after source adds marks over the same text", async () => {
  const find = captureVisualViews();
  const value = "起点\n\n" + "尾".repeat(24000) + "\n";
  const { container, getByText } = render(
    <Harness initialMode="visual" initialValue={value} />,
  );
  await waitFor(() => expect(find(container)).toBeTruthy());
  await act(
    async () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
  );
  const view = find(container)!;
  act(() => view.dispatch(view.state.tr.insertText("甲乙", 2)));
  const toggle = () => fireEvent.click(getByText("Toggle"));
  toggle();
  const source = SourceView.findFromDOM(
    container.querySelector<HTMLElement>(".cm-editor")!,
  )!;
  act(() => source.dispatch({ changes: { from: 0, to: 4, insert: "**起甲乙点**" } }));
  toggle();
  expect(view.state.doc.firstChild?.firstChild?.marks[0]?.type.name).toBe("strong");
  act(() => expect(undoVisual(view.state, view.dispatch)).toBe(true));
  expect(view.state.doc.firstChild?.textContent).toBe("起点");
  expect(container.querySelector("output")!.textContent).toBe(
    "**起点**\n\n" + "尾".repeat(24000) + "\n",
  );
  act(() => expect(redoVisual(view.state, view.dispatch)).toBe(true));
  expect(view.state.doc.firstChild?.textContent).toBe("起甲乙点");
});

it("can prepare a visible long document after scrolling without focusing or writing", async () => {
  const prepare = vi.spyOn(VisualMarkdownSerializer.prototype, "prepare");
  const find = captureVisualViews();
  const initialValue = ("很长的正文".repeat(32) + "\n\n").repeat(160);
  const { container } = render(
    <Harness initialMode="visual" initialValue={initialValue} />,
  );
  await waitFor(() => expect(find(container)).toBeTruthy());
  const view = find(container)!;
  const scroller = container.querySelector<HTMLElement>(".visual-markdown-editor")!;
  const original = view.state;
  scroller.scrollTop = 230;
  fireEvent.scroll(scroller);
  await waitFor(() => expect(prepare).toHaveBeenCalledWith(original.doc));
  expect(view.hasFocus()).toBe(false);
  expect(view.state.doc).toBe(original.doc);
  expect(scroller.scrollTop).toBe(230);
  expect(container.querySelector("output")!.textContent).toBe(initialValue);
  expect(undoVisual(view.state)).toBe(false);
});

it.each(["window", "surface"])(
  "resumes interrupted preparation when the %s returns without focus",
  async (target) => {
    const prepare = vi.spyOn(VisualMarkdownSerializer.prototype, "prepare");
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    vi.spyOn(surfaces, "usesBoundedViewport").mockReturnValue(true);
    // This test never measures the source viewport. Real IO runs asynchronously.
    vi.spyOn(IntersectionObserver.prototype, "observe").mockImplementation(() => {});
    const find = captureVisualViews();
    const initialValue = ("很长的正文".repeat(32) + "\n\n").repeat(160);
    const { container, getByText } = render(
      <Harness initialMode="visual" initialValue={initialValue} />,
    );
    await waitFor(() => expect(find(container)).toBeTruthy());
    const view = find(container)!;
    const scroller = container.querySelector<HTMLElement>(".visual-markdown-editor")!;
    const original = view.state;
    scroller.scrollTop = 230;
    fireEvent.scroll(scroller);
    const toggle = getByText("Toggle");
    if (target === "surface") fireEvent.click(toggle);
    await act(async () => new Promise((resolve) => setTimeout(resolve, 260)));
    expect(prepare).not.toHaveBeenCalled();
    hidden.mockReturnValue(false);
    fireEvent(document, new Event("visibilitychange"));
    if (target === "surface") {
      await act(async () => new Promise((resolve) => setTimeout(resolve, 220)));
      expect(prepare).not.toHaveBeenCalled();
      fireEvent.click(toggle);
    }
    expect(prepare).not.toHaveBeenCalled();
    await waitFor(() => expect(prepare).toHaveBeenCalledWith(original.doc));
    expect(view.hasFocus()).toBe(false);
    expect(view.state.doc).toBe(original.doc);
    expect(scroller.scrollTop).toBe(230);
    expect(view.state.selection.eq(original.selection)).toBe(true);
    expect(container.querySelector("output")!.textContent).toBe(initialValue);
    expect(undoVisual(view.state)).toBe(false);
  },
);

it("parks the long WebKit view without accepting hidden edits or losing mapped history", async () => {
  const bounded = vi.spyOn(surfaces, "usesBoundedViewport").mockReturnValue(true);
  try {
    const find = captureVisualViews();
    const value = "---\ntitle: 标题\n---\n\n重复\n\n重复\n\n" + "尾".repeat(200000);
    const { container, getByText, unmount } = render(
      <Harness initialMode="visual" initialValue={value} />,
    );
    await waitFor(() => expect(find(container)).toBeTruthy());
    await act(
      async () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
    );
    const view = find(container)!;
    const before = view.state.doc;
    const tabIndex = view.dom.tabIndex;
    expect(view.dom).toHaveAttribute("spellcheck", "false");
    const toggle = getByText("Toggle");
    fireEvent.click(toggle);
    expect(view.dom.isConnected).toBe(true);
    expect(view.dom.closest("[data-parked-visual]")).toHaveAttribute("aria-hidden", "true");
    expect(view.dom.tabIndex).toBe(-1);
    const source = SourceView.findFromDOM(
      container.querySelector<HTMLElement>(".markdown-editor__source-host .cm-editor")!,
    )!;
    const read = vi.spyOn(source.state.doc, "toString");
    fireEvent.click(toggle);
    fireEvent.click(toggle);
    expect(read).not.toHaveBeenCalled();
    read.mockRestore();
    act(() => {
      source.focus();
      view.dom.focus();
      view.dispatch(view.state.tr.insertText("丢弃", 1));
      source.dispatch({ changes: { from: value.lastIndexOf("重复") + 2, insert: "中文" } });
    });
    expect(view.state.doc).toBe(before);
    expect(document.activeElement).not.toBe(view.dom);
    fireEvent.click(toggle);
    expect(find(container)).toBe(view);
    expect(view.dom.tabIndex).toBe(tabIndex);
    expect(view.state.doc.child(0).textContent).toBe("重复");
    expect(view.state.doc.child(1).textContent).toBe("重复中文");
    expect(view.state.doc.lastChild).toBe(before.lastChild);
    expect(undoVisual(view.state)).toBe(false);
    act(() => view.dispatch(view.state.tr.insertText("可视", 1)));
    fireEvent.click(toggle);
    expect(source.state.doc.toString()).toContain("可视重复\n\n重复中文");
    act(() => expect(undoSource(source)).toBe(true));
    fireEvent.click(toggle);
    expect(view.state.doc.child(1).textContent).toBe("重复");
    act(() => expect(undoVisual(view.state, view.dispatch)).toBe(true));
    expect(view.state.doc.eq(before)).toBe(true);
    unmount();
    expect(view.dom.isConnected).toBe(false);
  } finally {
    bounded.mockRestore();
  }
});

it("freezes detached visual work, reuses its view, and maps Undo around edits in the other surface", async () => {
  const findVisual = captureVisualViews();
  const creations = vi.spyOn(Editor, "make");
  const { container, getByText, getByRole } = render(<Harness findRequest={1} />);
  expect(creations).not.toHaveBeenCalled();
  const source = SourceView.findFromDOM(
    container.querySelector<HTMLElement>(".cm-editor")!,
  )!;
  act(() => source.dispatch({ changes: { from: 0, insert: "SOURCE " } }));
  fireEvent.click(getByText("Toggle"));
  await waitFor(() => expect(findVisual(container)).toBeTruthy());
  await act(
    async () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
  );
  const visual = findVisual(container)!;
  fireEvent.change(getByRole("textbox", { name: "当前页查找" }), {
    target: { value: "first" },
  });
  fireEvent.click(getByRole("button", { name: "显示替换" }));
  fireEvent.change(getByRole("textbox", { name: "替换为" }), {
    target: { value: "HIDDEN" },
  });
  const before = visual.state.doc;
  fireEvent.click(getByText("Toggle"));
  expect(visual.dom.isConnected).toBe(false);
  const hiddenDispatch = vi.spyOn(visual, "dispatch");
  act(() => {
    for (let i = 0; i < 25; i++)
      source.dispatch({ changes: { from: source.state.doc.length, insert: "x" } });
  });
  expect(visual.state.doc).toBe(before);
  expect(hiddenDispatch).not.toHaveBeenCalled();
  // The detached find/replace controls are absent from document focus/queries;
  // Enter in the active surface cannot trigger their replacement.
  fireEvent.keyDown(source.contentDOM, { key: "Enter" });
  expect(visual.state.doc).toBe(before);
  const afterTyping = source.state.doc.toString();
  fireEvent.click(getByText("Toggle"));
  expect(findVisual(container)).toBe(visual);
  expect(visual.state.doc.textContent).toContain("x".repeat(25));
  expect(container.querySelector("output")?.textContent).toBe(afterTyping);
  let secondEnd = 0;
  visual.state.doc.descendants((node, position) => {
    if (node.isText && node.text === "second") secondEnd = position + node.nodeSize;
  });
  act(() => visual.dispatch(visual.state.tr.insertText(" VISUAL", secondEnd)));
  fireEvent.click(getByText("Toggle"));
  expect(source.state.doc.toString()).toContain("second VISUAL");
  fireEvent.click(getByText("Toggle"));
  act(() => expect(undoVisual(visual.state, visual.dispatch)).toBe(true));
  expect(container.querySelector("output")).not.toHaveTextContent("VISUAL");
  expect(container.querySelector("output")).toHaveTextContent("SOURCE");
  expect(container.querySelector("output")).toHaveTextContent("x".repeat(25));
  expect(creations).toHaveBeenCalledTimes(1);
});

it.each(["source", "visual"] as const)(
  "ignores an image result after its %s surface is detached",
  async (initialMode) => {
    const findVisual = captureVisualViews();
    let complete!: (value: string) => void;
    const image = new Promise<string>((resolve) => {
      complete = resolve;
    });
    const onImagePaste = vi.fn(() => image);
    const { container, getByText } = render(
      <Harness initialMode={initialMode} onImagePaste={onImagePaste} />,
    );
    await waitFor(() =>
      expect(
        initialMode === "visual"
          ? findVisual(container)
          : container.querySelector(".cm-editor"),
      ).toBeTruthy(),
    );
    await act(
      async () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
    );
    const source =
      initialMode === "source"
        ? SourceView.findFromDOM(container.querySelector<HTMLElement>(".cm-editor")!)!
        : null;
    const initial = source?.contentDOM ?? findVisual(container)!.dom;
    const paste = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(paste, "clipboardData", {
      value: {
        getData: () => "",
        types: ["image/png"],
        items: [{ kind: "file", type: "image/png", getAsFile: () => null }],
        files: [],
      },
    });
    fireEvent(initial, paste);
    expect(onImagePaste).toHaveBeenCalledOnce();
    fireEvent.click(getByText("Toggle"));
    await waitFor(() =>
      expect(
        initialMode === "source"
          ? findVisual(container)
          : container.querySelector(".cm-editor"),
      ).toBeTruthy(),
    );
    await act(
      async () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
    );
    act(() => {
      if (initialMode === "source") {
        const visual = findVisual(container)!;
        visual.dispatch(visual.state.tr.insertText("KEEP ", 1));
      } else {
        const code = SourceView.findFromDOM(
          container.querySelector<HTMLElement>(".cm-editor")!,
        )!;
        code.dispatch({ changes: { from: 0, insert: "KEEP " } });
      }
    });
    const current = container.querySelector("output")?.textContent;
    await act(async () => {
      complete("![old](./image.png)");
      await image;
    });
    expect(container.querySelector("output")?.textContent).toBe(current);
    expect(container.querySelector("output")).toHaveTextContent("KEEP");
    expect(container.querySelector("output")).not.toHaveTextContent("image.png");
  },
);

it.each(["source", "visual"] as const)(
  "discards a deferred %s IME merge when switching surfaces",
  async (initialMode) => {
    const findVisual = captureVisualViews();
    const { container, getByText } = render(<Harness initialMode={initialMode} />);
    await waitFor(() =>
      expect(
        initialMode === "visual"
          ? findVisual(container)
          : container.querySelector(".cm-editor"),
      ).toBeTruthy(),
    );
    await act(
      async () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
    );
    const source =
      initialMode === "source"
        ? SourceView.findFromDOM(container.querySelector<HTMLElement>(".cm-editor")!)!
        : null;
    const visual = initialMode === "visual" ? findVisual(container)! : null;
    const content = source?.contentDOM ?? visual!.dom;
    fireEvent.compositionStart(content);
    fireEvent.click(getByText("External"));
    act(() => {
      if (source) source.dispatch({ changes: { from: 0, insert: "STALE " } });
      else visual!.dispatch(visual!.state.tr.insertText("STALE ", 1));
    });
    fireEvent.compositionEnd(content);
    fireEvent.click(getByText("Toggle"));
    await waitFor(() =>
      expect(
        initialMode === "source"
          ? findVisual(container)
          : container.querySelector(".cm-editor"),
      ).toBeTruthy(),
    );
    await act(
      async () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
    );
    expect(container.querySelector("output")).toHaveTextContent("REMOTE");
    expect(container.querySelector("output")).not.toHaveTextContent("STALE");
    fireEvent.click(getByText("Toggle"));
    const currentText = source
      ? source.state.doc.toString()
      : visual!.state.doc.textContent;
    expect(currentText).toContain("REMOTE");
    expect(currentText).not.toContain("STALE");
  },
);

it.each(["visual", "source"] as const)(
  "preserves %s edits between two updated links",
  async (mode) => {
    const find = captureVisualViews();
    let text = "# Topic\n\n[a](old.md) middle [b](old.md)\n";
    const renderEditor = (
      linkEdits?: { start: number; end: number; before: string; after: string }[],
    ) => (
      <MarkdownEditor
        autofocus={false}
        documentId="/guide.md"
        editorKey={1}
        mode="normal"
        presentationMode={mode}
        value={text}
        onChange={(value) => {
          text = value;
        }}
        linkEdits={linkEdits}
      />
    );
    const { container, rerender, unmount } = render(renderEditor());
    await waitFor(() =>
      expect(
        mode === "visual" ? find(container) : container.querySelector(".cm-editor"),
      ).toBeTruthy(),
    );
    await act(
      async () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
    );
    const view =
      mode === "visual"
        ? find(container)!
        : SourceView.findFromDOM(container.querySelector<HTMLElement>(".cm-editor")!)!;
    act(() => {
      if (view instanceof SourceView)
        view.dispatch({ changes: { from: text.indexOf("middle"), insert: "NEW" } });
      else {
        let pos = 0;
        view.state.doc.descendants((node, at) => {
          if (node.isText && node.text?.includes("middle"))
            pos = at + node.text.indexOf("middle");
        });
        view.dispatch(view.state.tr.insertText("NEW", pos));
      }
    });
    expect(text).toContain("NEWmiddle");
    rerender(renderEditor());
    const edits = [...text.matchAll(/old\.md/gu)].map(({ index }) => ({
      start: index,
      end: index + 6,
      before: "old.md",
      after: "new-file.md",
    }));
    text = text.replaceAll("old.md", "new-file.md");
    rerender(renderEditor(edits));
    act(() =>
      expect(
        view instanceof SourceView
          ? undoSource(view)
          : undoVisual(view.state, view.dispatch),
      ).toBe(true),
    );
    expect(text).not.toContain("NEW");
    expect(text.match(/new-file.md/gu)).toHaveLength(2);
    act(() =>
      expect(
        view instanceof SourceView
          ? redoSource(view)
          : redoVisual(view.state, view.dispatch),
      ).toBe(true),
    );
    expect(text).toContain("NEWmiddle");
    unmount();
  },
);

it("does not restore stale visual text when Undo follows a source edit", async () => {
  const findVisual = captureVisualViews();
  const { container, getByText } = render(<Harness initialMode="visual" />);
  await waitFor(() => expect(findVisual(container)).toBeTruthy());
  await act(
    async () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
  );
  const visual = findVisual(container)!;
  act(() => visual.dispatch(visual.state.tr.insertText("VISUAL ", 1)));
  fireEvent.click(getByText("Toggle"));
  const source = SourceView.findFromDOM(
    container.querySelector<HTMLElement>(".cm-editor")!,
  )!;
  act(() =>
    source.dispatch({ changes: { from: source.state.doc.length, insert: "SOURCE" } }),
  );
  fireEvent.click(getByText("Toggle"));
  act(() => expect(undoVisual(visual.state, visual.dispatch)).toBe(true));
  expect(container.querySelector("output")).not.toHaveTextContent("VISUAL");
  expect(container.querySelector("output")).toHaveTextContent("SOURCE");
  fireEvent.click(getByText("Toggle"));
  expect(source.state.doc.toString()).toContain("SOURCE");
  expect(source.state.doc.toString()).not.toContain("VISUAL");
});

it("keeps complex references, examples and definitions distinct across visual and source edits", async () => {
  // A synchronous geometry callback can run before CodeMirror has mounted.
  vi.spyOn(IntersectionObserver.prototype, "observe").mockImplementation(() => {});
  const original =
    '# 测试\n\n编辑此处\n\n[**加粗**与 `code`][doc] [路径][uri] ![图][pic] [左\\[右\\]][doc] [文档][doc] [文档](./a.md "标题")\n\n> [引用][doc]\n\n- [x] [任务][doc]\n  - 嵌套\n\n| 表 | 说明 |\n| --- | --- |\n| 链接 | [表格][doc] |\n\n代码 `[文档](./a.md "标题")` 和 $x_i^2$。\n\n~~~md\n[文档](./a.md "标题")\n[fake]: 假\n~~~\n\n[doc]: ./a.md "标题"\n[uri]: <./b (1).md> "A"\n[pic]: img/chart.svg\n[unused]: ./unused.md\n' +
    "\n" +
    ("长文数据".repeat(24) + "\n\n").repeat(265);
  const findVisual = captureVisualViews();
  const { container, getByText } = render(
    <Harness initialMode="visual" initialValue={original} />,
  );
  const read = () => container.querySelector("output")!.textContent!;
  const check = (destination: string) => {
    const value = read();
    for (const ref of [
      "[**加粗**与 `code`][doc]",
      "[路径][uri]",
      "![图][pic]",
      "[左\\[右\\]][doc]",
      "[文档][doc]",
      "[引用][doc]",
      "[任务][doc]",
      "[表格][doc]",
      '`[文档](./a.md "标题")`',
      "[fake]: 假",
      '[uri]: <./b (1).md> "A"',
      "[unused]: ./unused.md",
    ])
      expect(value.slice(0, 600) + value.slice(-200)).toContain(ref);
    expect(value.split('[文档](./a.md "标题")')).toHaveLength(4);
    expect(value.split("[doc]: " + destination + ' "标题"')).toHaveLength(2);
  };
  for (let i = 0; i < 3; i++) {
    await waitFor(() => expect(findVisual(container)).toBeTruthy());
    await act(async () => new Promise<void>((r) => requestAnimationFrame(() => r())));
    const view = findVisual(container)!;
    const before = read();
    act(() => view.dispatch(view.state.tr.insertText("改", 2)));
    check(i === 0 ? "./a.md" : "./新.md");
    const after = read();
    act(() => expect(undoVisual(view.state, view.dispatch)).toBe(true));
    expect(read() === before).toBe(true);
    act(() => expect(redoVisual(view.state, view.dispatch)).toBe(true));
    expect(read() === after).toBe(true);
    fireEvent.click(getByText("Toggle"));
    const source = await waitFor(() => {
      const dom = container.querySelector(".markdown-editor__source-host .cm-editor");
      expect(dom).toBeTruthy();
      return SourceView.findFromDOM(dom as HTMLElement)!;
    });
    if (i === 0) {
      const from = source.state.doc.toString().lastIndexOf("./a.md");
      act(() => source.dispatch({ changes: { from, to: from + 6, insert: "./新.md" } }));
    }
    fireEvent.click(getByText("Toggle"));
  }
});

it("preserves references and exact undo after editing a long visual note", async () => {
  const inspect = vi.spyOn(references, "referenceSpelling");
  const original =
    "---\ntitle: 测试\n---\n\n首段文字\n\n[参考资料][a]\n\n[a]: ./撰写.md\n\n[备用]: ./其他.md\n\n" +
    ("样本数据。".repeat(17) + "\n\n").repeat(380);
  const capture = captureVisualViews();
  const slot = new TabHistoryCache().forTab("a", 1);
  let text = original;
  const mount = () =>
    render(
      <MarkdownEditor
        historySlot={slot}
        autofocus={false}
        documentId="/long.md"
        editorKey={1}
        instanceId="a"
        mode="normal"
        presentationMode="visual"
        value={text}
        onChange={(v) => {
          text = v;
        }}
      />,
    );
  const { container, unmount } = mount();
  await waitFor(() => expect(capture(container)).toBeTruthy());
  await act(async () => new Promise<void>((r) => requestAnimationFrame(() => r())));
  const view = capture(container)!;
  act(() => view.dispatch(view.state.tr.insertText("增补", 3)));
  const edited = text;
  expect(inspect.mock.calls.at(-1)?.[2]?.definitions).toEqual([
    "[a]: ./撰写.md",
    "[备用]: ./其他.md",
  ]);
  expect(edited).toContain("首段增补文字");
  expect(edited).toContain("[参考资料][a]");
  expect(edited.match(/\[a\]: \.\/撰写.md/gu)).toHaveLength(1);
  expect(edited).toContain("[备用]: ./其他.md");
  act(() => expect(undoVisual(view.state, view.dispatch)).toBe(true));
  expect(text).toBe(original);
  act(() => expect(redoVisual(view.state, view.dispatch)).toBe(true));
  expect(text).toBe(edited);
  unmount();
  const again = mount();
  await waitFor(() => expect(capture(again.container)).toBeTruthy());
  await act(async () => new Promise<void>((r) => requestAnimationFrame(() => r())));
  const second = capture(again.container)!;
  act(() => second.dispatch(second.state.tr.insertText("再改", 2)));
  expect(inspect.mock.calls.at(-1)?.[2]?.spans).toHaveLength(1);
  expect(text).toContain("[参考资料][a]");
  expect(text).toContain("[备用]: ./其他.md");
});

it.each(["visual", "source"] as const)(
  "appends to the %s editor as a single undo step without moving focus",
  async (mode) => {
    const capture = captureVisualViews();
    let text = "目标\n";
    const { container } = render(
      <MarkdownEditor
        autofocus={false}
        documentId="/b.md"
        editorKey={1}
        instanceId="b"
        mode="normal"
        presentationMode={mode}
        value={text}
        onChange={(v) => {
          text = v;
        }}
      />,
    );
    await waitFor(() =>
      expect(
        mode === "visual" ? capture(container) : container.querySelector(".cm-editor"),
      ).toBeTruthy(),
    );
    await act(async () => new Promise<void>((r) => requestAnimationFrame(() => r())));
    const focus = document.activeElement;
    act(() =>
      expect(appendExcerpt(container, mode, text, "> 摘录\n\n[来源](a.md)\n")).toBe(true),
    );
    expect(text).toContain("[来源](a.md)");
    expect(document.activeElement).toBe(focus);
    const view = capture(container);
    act(() =>
      expect(
        view
          ? undoVisual(view.state, view.dispatch)
          : undoSource(
              SourceView.findFromDOM(container.querySelector<HTMLElement>(".cm-editor")!)!,
            ),
      ).toBe(true),
    );
    expect(text).toBe("目标\n");
  },
);
