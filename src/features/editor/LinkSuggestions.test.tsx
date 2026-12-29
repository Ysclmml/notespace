import { act, fireEvent, render, screen } from "@testing-library/react";
import { useLayoutEffect, useRef } from "react";
import { expect, it, vi } from "vitest";
import { useLinkSuggestions } from "./LinkSuggestions";
import { linkQuery } from "./linkCompletion";

const flush = () =>
  act(async () => {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  });

function fixture() {
  const catalog = {
    files: [
      {
        workspace: { path: "/w", name: "w" },
        node: {
          name: "细节 说明.md",
          relativePath: "细节 说明.md",
          kind: "markdown" as const,
          path: "/w/细节 说明.md",
        },
      },
    ],
    read: vi.fn(async () => "# 示例\n## 要点"),
  };
  const insert = vi.fn();
  const renderEditor = vi.fn();
  const rect = vi.fn(() => ({ top: 275, bottom: 300, left: 20 }));
  let value = "";
  const read = vi.fn(() => {
    const query = linkQuery(value, value.length, "");
    return query && { ...query, rect, insert };
  });
  function Editor({ source }: { source: string }) {
    renderEditor();
    const input = useRef<HTMLInputElement>(null);
    const install = useLinkSuggestions(catalog, source, "zh-CN", false);
    useLayoutEffect(() => install(input.current!, read), [install]);
    return (
      <div className="cm-scroller">
        <input ref={input} />
      </div>
    );
  }
  const mounted = render(<Editor source="/w/main.md" />);
  const el = screen.getByRole("textbox");
  const scroll = el.parentElement!;
  scroll.scrollTop = 630;
  el.focus();
  const input = (text: string, commit = false) => {
    value += text;
    fireEvent.input(el, {
      data: text,
      isComposing: commit,
      inputType: commit ? "insertFromComposition" : "insertText",
    });
  };
  const mark = (text: string) => {
    fireEvent.compositionStart(el);
    fireEvent.input(el, {
      data: text,
      isComposing: true,
      inputType: "insertCompositionText",
    });
    fireEvent.compositionEnd(el, { data: "" });
  };
  return {
    el,
    scroll,
    input,
    mark,
    read,
    insert,
    catalog,
    renderEditor,
    rect,
    unmount: mounted.unmount,
    changeFile: () => mounted.rerender(<Editor source="/w/other.md" />),
  };
}

it("accepts a separate insertFromComposition with a stale composing flag, never a marked update", async () => {
  const { input, el, mark, scroll, insert, read } = fixture();
  input("[[");
  await flush();
  read.mockClear();
  mark("xi");
  fireEvent.input(el, {
    data: "xijie",
    isComposing: true,
    inputType: "insertCompositionText",
  });
  await flush();
  expect(read).not.toHaveBeenCalled();
  input("细节", true);
  expect(fireEvent.keyDown(el, { key: "Tab" })).toBe(false);
  await flush();
  mark("yaodian");
  input("要点", true);
  expect(fireEvent.keyDown(el, { key: "Enter", keyCode: 229 })).toBe(true);
  await flush();
  expect(document.querySelector(".link-suggestions footer span")).toHaveTextContent(
    "细节 说明",
  );
  expect(insert).not.toHaveBeenCalled();
  fireEvent.keyDown(el, { key: "Enter" });
  expect(insert).toHaveBeenCalledWith("要点", "细节%20说明.md#要点");
  expect(scroll.scrollTop).toBe(630);
});

it("wraps the suggestion list without measuring the first option or scrolling the editor", async () => {
  const { el, scroll, input, catalog } = fixture();
  catalog.files.push({
    workspace: catalog.files[0]!.workspace,
    node: {
      name: "第二.md",
      relativePath: "第二.md",
      kind: "markdown",
      path: "/w/第二.md",
    },
  });
  input("[[");
  await flush();
  const list = screen.getByRole("listbox");
  const options = screen.getAllByRole("option");
  expect(options).toHaveLength(2);
  const measure = vi.fn(() => 0);
  Object.defineProperty(list, "clientHeight", { value: 42 });
  Object.defineProperty(options[0]!, "offsetTop", { get: measure });
  Object.defineProperties(options[1]!, {
    offsetTop: { value: 42 },
    offsetHeight: { value: 42 },
  });
  fireEvent.keyDown(el, { key: "ArrowDown" });
  expect(list.scrollTop).toBe(42);
  fireEvent.keyDown(el, { key: "ArrowDown" });
  expect(list.scrollTop).toBe(0);
  expect(measure).not.toHaveBeenCalled();
  expect(scroll.scrollTop).toBe(630);
});

it("keeps the chosen file across empty WebKit composition ends until the separate Chinese commit", async () => {
  const { el, scroll, input, mark, read, insert, catalog } = fixture();
  input("[[");
  await flush();
  expect(screen.getByRole("option")).toHaveTextContent("细节 说明");
  expect(scroll).not.toContainElement(screen.getByRole("listbox"));
  expect(fireEvent.keyDown(el, { key: "Enter", keyCode: 229 })).toBe(true);
  expect(fireEvent.keyDown(el, { key: "ArrowDown", isComposing: true })).toBe(true);
  read.mockClear();
  for (const text of ["x", "xi", "xi'jie"]) {
    mark(text);
    await flush();
    expect(screen.queryByRole("listbox")).toBeNull();
  }
  expect(read).not.toHaveBeenCalled();
  input("细节");
  await flush();
  expect(fireEvent.keyDown(el, { key: "Tab" })).toBe(false);
  await flush();
  expect(catalog.read).toHaveBeenCalledWith("/w/细节 说明.md");
  mark("yao'dian");
  await flush();
  input("要点");
  await flush();
  expect(screen.getByRole("option")).toHaveTextContent("要点");
  expect(catalog.read).toHaveBeenCalledOnce();
  expect(insert).not.toHaveBeenCalled();
  fireEvent.keyDown(el, { key: "Enter" });
  expect(insert).toHaveBeenCalledWith("要点", "细节%20说明.md#要点");
  expect(document.activeElement).toBe(el);
  expect(scroll.scrollTop).toBe(630);
});

it("handles a commit in compositionend even when the delimiter was typed within the same frame", async () => {
  const { input, el } = fixture();
  input("[[");
  fireEvent.compositionStart(el);
  input("细节");
  expect(fireEvent.keyDown(el, { key: "Enter" })).toBe(true);
  fireEvent.compositionEnd(el, { data: "细节" });
  await flush();
  expect(screen.getByRole("option")).toHaveTextContent("细节 说明");
});

it("resumes the prefix after clicking back, without intercepting candidate keys or scrolling", async () => {
  const { input, el, scroll, read, insert, catalog } = fixture();
  input("[[");
  await flush();
  fireEvent.pointerDown(el);
  read.mockClear();
  fireEvent.compositionStart(el);
  fireEvent.input(el, {
    data: "ss",
    isComposing: true,
    inputType: "insertCompositionText",
  });
  expect(fireEvent.keyDown(el, { key: "Tab" })).toBe(true);
  expect(fireEvent.keyDown(el, { key: "Enter" })).toBe(true);
  await flush();
  expect(read).not.toHaveBeenCalled();
  expect(screen.queryByRole("listbox")).toBeNull();
  input("细节");
  fireEvent.compositionEnd(el, { data: "" });
  await flush();
  expect(screen.getByRole("option")).toHaveTextContent("细节 说明");
  expect(fireEvent.keyDown(el, { key: "Tab" })).toBe(false);
  await flush();
  fireEvent.compositionStart(el);
  input("要点");
  fireEvent.compositionEnd(el, { data: "" });
  await flush();
  expect(screen.getByRole("option")).toHaveTextContent("要点");
  expect(catalog.read).toHaveBeenCalledOnce();
  expect(fireEvent.keyDown(el, { key: "Enter" })).toBe(false);
  expect(insert).toHaveBeenCalledWith("要点", "细节%20说明.md#要点");
  expect(scroll.scrollTop).toBe(630);
  expect(document.activeElement).toBe(el);
});

it("restores file and heading choices after Sogou cancels marked text with Escape", async () => {
  const { el, input, mark, insert, catalog, scroll } = fixture();
  const cancelMarked = async () => {
    mark("xi");
    expect(fireEvent.keyDown(el, { key: "Escape", keyCode: 229 })).toBe(true);
    await flush();
  };
  input("[[");
  await flush();
  await cancelMarked();
  expect(screen.getByRole("option")).toHaveTextContent("细节 说明");
  input("细节");
  fireEvent.keyDown(el, { key: "Tab" });
  await flush();
  await cancelMarked();
  expect(screen.getAllByRole("option")[1]).toHaveTextContent("要点");
  expect(catalog.read).toHaveBeenCalledOnce();
  expect(fireEvent.keyDown(el, { key: "Escape" })).toBe(false);
  await flush();
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(insert).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(el);
  expect(scroll.scrollTop).toBe(630);
});

it("resolves the heading on release of a Sogou choice before the next Enter", async () => {
  const { el, input, insert, catalog } = fixture();
  input("[[细节");
  fireEvent.keyDown(el, { key: "Tab" });
  await flush();
  fireEvent.compositionStart(el);
  input("要点");
  fireEvent.compositionEnd(el, { data: "要点" });
  expect(fireEvent.keyDown(el, { key: "2", keyCode: 229 })).toBe(true);
  expect(fireEvent.keyUp(el, { key: "2" })).toBe(true);
  await act(async () => {});
  expect(insert).not.toHaveBeenCalled();
  expect(fireEvent.keyDown(el, { key: "Enter" })).toBe(false);
  expect(insert).toHaveBeenCalledWith("要点", "细节%20说明.md#要点");
  expect(catalog.read).toHaveBeenCalledOnce();
});

it("uses the committed file for an immediate Tab before the first paint", async () => {
  const { el, scroll, input, insert, catalog } = fixture();
  input("[[");
  await flush();
  fireEvent.compositionStart(el);
  input("细节");
  expect(fireEvent.keyDown(el, { key: "Tab", keyCode: 229 })).toBe(true);
  fireEvent.compositionEnd(el, { data: "细节" });
  expect(fireEvent.keyDown(el, { key: "Tab" })).toBe(false);
  await flush();
  expect(screen.getAllByRole("option")[1]).toHaveTextContent("要点");
  expect(catalog.read).toHaveBeenCalledOnce();
  fireEvent.compositionStart(el);
  input("要点");
  fireEvent.compositionEnd(el, { data: "要点" });
  expect(fireEvent.keyDown(el, { key: "Enter", keyCode: 229 })).toBe(true);
  expect(insert).not.toHaveBeenCalled();
  await flush();
  fireEvent.keyDown(el, { key: "Enter" });
  expect(insert).toHaveBeenCalledWith("要点", "细节%20说明.md#要点");
  expect(scroll.scrollTop).toBe(630);
});

it("leaves Tab alone if the pending query no longer has a match", async () => {
  const { el, input, read, catalog } = fixture();
  input("[[");
  await flush();
  input("不匹配");
  expect(fireEvent.keyDown(el, { key: "Tab" })).toBe(true);
  await flush();
  expect(read).toHaveBeenCalledTimes(2);
  expect(catalog.read).not.toHaveBeenCalled();
  expect(screen.queryByRole("listbox")).toBeNull();
});

it("checks a relocated caret only once on plain text and discards it on scroll", async () => {
  const { input, el, read, scroll } = fixture();
  fireEvent.pointerDown(el);
  input("正文");
  await flush();
  input("继续");
  await flush();
  expect(read).toHaveBeenCalledOnce();
  input("[[");
  await flush();
  fireEvent.pointerDown(el);
  fireEvent.scroll(scroll);
  input("细节");
  await flush();
  expect(screen.queryByRole("listbox")).toBeNull();
});

it("filters split commits without re-rendering the host and only measures settled headings once", async () => {
  const { el, input, mark, scroll, rect, renderEditor, insert, catalog } = fixture();
  renderEditor.mockClear();
  input("[[");
  await flush();
  for (const [pinyin, commit] of [
    ["xi", "细"],
    ["jie", "节"],
  ] as const) {
    mark(pinyin);
    input(commit);
    await flush();
  }
  const file = screen.getByRole("option");
  const choose = screen.getByRole("button", { name: "选择标题 · 细节 说明" });
  rect.mockClear();
  expect(fireEvent.mouseDown(choose)).toBe(false);
  fireEvent.click(choose);
  await flush();
  expect(rect).toHaveBeenCalledOnce();
  fireEvent.click(file);
  expect(insert).not.toHaveBeenCalled();
  for (const [pinyin, commit] of [
    ["yao", "要"],
    ["dian", "点"],
  ] as const) {
    mark(pinyin);
    expect(screen.queryByRole("listbox")).toBeNull();
    input(commit);
    await flush();
  }
  fireEvent.click(screen.getByRole("option"));
  expect(insert).toHaveBeenCalledWith("要点", "细节%20说明.md#要点");
  expect(catalog.read).toHaveBeenCalledOnce();
  expect(renderEditor).not.toHaveBeenCalled();
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(document.activeElement).toBe(el);
  expect(scroll.scrollTop).toBe(630);
});

it("cancels slow heading results and removes the detached menu on unmount", async () => {
  const { el, input, catalog, unmount, insert } = fixture();
  let finish!: (text: string) => void;
  catalog.read.mockReturnValueOnce(
    new Promise<string>((resolve) => {
      finish = resolve;
    }),
  );
  input("[[细节");
  await flush();
  fireEvent.keyDown(el, { key: "Tab" });
  expect(await screen.findByText("正在读取标题…")).toBeInTheDocument();
  unmount();
  finish("# 迟到的标题");
  await flush();
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(insert).not.toHaveBeenCalled();
});

it.each(["blur", "scroll", "file", "Escape"])(
  "drops a pending prefix on %s and ignores the late commit",
  async (action) => {
    const { input, el, scroll, mark, changeFile, insert } = fixture();
    input("[[");
    await flush();
    mark("xi");
    if (action === "file") changeFile();
    if (action === "scroll") fireEvent.scroll(scroll);
    if (action === "blur") {
      el.blur();
      el.focus();
    }
    if (action === "Escape") fireEvent.keyDown(el, { key: "Escape" });
    input("细节");
    await flush();
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(fireEvent.keyDown(el, { key: "Enter" })).toBe(true);
    expect(insert).not.toHaveBeenCalled();
  },
);

it("asks for the exact path before loading a heading from same-name files", async () => {
  const { el, input, catalog, scroll, insert } = fixture();
  const other = {
    ...catalog.files[0]!,
    node: {
      ...catalog.files[0]!.node,
      path: "/w/sub/细节 说明.md",
      relativePath: "sub/细节 说明.md",
    },
  };
  catalog.files.push(other);
  input("[[细节 说明#要点");
  await flush();
  expect(screen.getByText(/有同名笔记/)).toBeVisible();
  expect(catalog.read).not.toHaveBeenCalled();
  fireEvent.keyDown(el, { key: "ArrowDown" });
  fireEvent.keyDown(el, { key: "Enter" });
  await flush();
  expect(catalog.read).toHaveBeenCalledWith(other.node.path);
  fireEvent.keyDown(el, { key: "Enter" });
  expect(insert).toHaveBeenCalledWith("要点", "sub/细节%20说明.md#要点");
  expect(scroll.scrollTop).toBe(630);
});
