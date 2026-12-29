import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { redo, undo } from "@milkdown/kit/prose/history";
import { TextSelection } from "@milkdown/kit/prose/state";
import { EditorView } from "@milkdown/kit/prose/view";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { VisualMarkdownEditor } from "./VisualMarkdownEditor";
import * as imageSources from "./imageSource";
import { VisualDocumentCache } from "./visualDocumentCache";
import {
  installCodeMirrorDomMeasurementStubs,
  installImmediateIntersectionObserverStub,
} from "./spike/domTestSupport";

beforeAll(() => {
  installCodeMirrorDomMeasurementStubs();
  installImmediateIntersectionObserverStub();
});

function captureView() {
  const views = new Set<EditorView>();
  const updateState = EditorView.prototype.updateState;
  vi.spyOn(EditorView.prototype, "updateState").mockImplementation(function (
    this: EditorView,
    state,
  ) {
    updateState.call(this, state);
    views.add(this);
  });
  return (container: HTMLElement) =>
    waitFor(() => {
      const view = [...views].find(
        (candidate) => candidate.dom === container.querySelector(".ProseMirror"),
      );
      expect(view).toBeTruthy();
      return view!;
    });
}

function imagePosition(view: EditorView, source: string): number {
  let result = -1;
  view.state.doc.descendants((node, position) => {
    if (node.type.name === "image" && node.attrs.src === source) result = position;
  });
  if (result < 0) throw new Error("Test image not found");
  return result;
}

it("formats only link rows and numbered captions and follows edits and Undo", async () => {
  const find = captureView();
  const change = vi.fn();
  const { container } = render(
    <VisualMarkdownEditor
      documentId="/fixture/guide.md"
      autofocus={false}
      onChange={change}
      value={[
        "# 技术说明",
        "[概览](./a.md) / [索引](./b.md)",
        "![图](./plot.png)",
        "图 1　工位采样曲线",
        "![图](./other.png)",
        "设备完成采样后上报。",
        "# 校验",
        "见 [概览](./a.md) 和 [索引](./b.md)。",
        "段中图片 ![图](./inline.png)",
        "图 2　不属于段中图片",
      ].join("\n\n")}
    />,
  );
  const view = await find(container);
  const { doc } = view.state;
  const expectLayout = () => {
    expect(container.querySelectorAll(".prose-links")).toHaveLength(1);
    expect(container.querySelectorAll(".prose-figure")).toHaveLength(1);
    expect(container.querySelectorAll(".prose-caption")).toHaveLength(1);
    expect(container.querySelector(".prose-caption")).toHaveTextContent("工位采样曲线");
  };
  expectLayout();
  expect(change).not.toHaveBeenCalled();
  const start = doc.child(0).nodeSize + 1;
  const caption = imagePosition(view, "./plot.png") + 3;
  act(() =>
    view.dispatch(
      view.state.tr
        .removeMark(start, start + 2, view.state.schema.marks.link!)
        .insertText("参见", caption),
    ),
  );
  expect(container.querySelector(".prose-links, .prose-caption, .prose-figure")).toBeNull();
  act(() => {
    expect(undo(view.state, view.dispatch)).toBe(true);
  });
  expectLayout();
  expect(view.state.doc.eq(doc)).toBe(true);
  act(() =>
    view.dispatch(
      view.state.tr.removeMark(start, start + 2, view.state.schema.marks.link!),
    ),
  );
  expect(container.querySelector(".prose-links")).toBeNull();
  expect(container.querySelector(".prose-caption")).toBeTruthy();
});

describe("unavailable visual images", () => {
  it("bounds dense local figures without changing inline images, selection or history", async () => {
    const find = captureView();
    const change = vi.fn();
    const open = vi.fn();
    const callbacks = new Map<Element, (visible: boolean) => void>();
    const Observer = window.IntersectionObserver;
    class Controlled extends Observer {
      constructor(private receive: IntersectionObserverCallback) {
        super(receive);
      }
      override observe(element: Element) {
        callbacks.set(element, (visible) =>
          this.receive(
            [{ target: element, isIntersecting: visible } as IntersectionObserverEntry],
            this,
          ),
        );
      }
      override unobserve(element: Element) {
        callbacks.delete(element);
      }
      override disconnect() {
        callbacks.clear();
      }
    }
    vi.stubGlobal("IntersectionObserver", Controlled);
    try {
      const resolve = imageSources.resolveMarkdownImageSource;
      vi.spyOn(imageSources, "resolveMarkdownImageSource").mockImplementation(
        (path, src) =>
          src === "./图-26.png" ? "asset://localhost/26.png" : resolve(path, src),
      );
      let grant!: (value: string) => void;
      const prepare = vi
        .spyOn(imageSources, "prepareMarkdownImageSource")
        .mockReturnValueOnce(
          new Promise<string>((done) => {
            grant = done;
          }),
        )
        .mockResolvedValue("asset://localhost/new.png");
      const files = Array.from({ length: 70 }, (_, i) => `![图 ${i}](./图-${i}.png)`);
      const { container, unmount } = render(
        <VisualMarkdownEditor
          documentId="/fixture/album.md"
          autofocus={false}
          onOpenVisual={open}
          onChange={change}
          value={
            files.join("\n\n") +
            "\n\n正文 ![行内](icon.png) 正文\n\n![外部](https://example.org/image.png)"
          }
        />,
      );
      const view = await find(container);
      const scroller = container.querySelector<HTMLElement>(".visual-markdown-editor")!;
      const figures = container.querySelectorAll(".visual-markdown-image--illustration");
      expect(figures).toHaveLength(70);
      const slot = figures[25]!;
      const image = slot.querySelector("img")!;
      expect(scroller.querySelectorAll("img[data-visual-image-source][src]")).toHaveLength(
        2,
      );
      const { doc, selection } = view.state;
      const notify = callbacks.get(slot)!;
      const top = scroller.scrollTop;
      const delayed = figures[26]!;
      expect(prepare).not.toHaveBeenCalled();
      callbacks.get(delayed)!(true);
      callbacks.get(delayed)!(false);
      grant("asset://localhost/stale.png");
      await Promise.resolve();
      expect(delayed.querySelector("img")).not.toHaveAttribute("src");
      callbacks.get(delayed)!(true);
      await waitFor(() =>
        expect(delayed.querySelector("img")).toHaveAttribute(
          "src",
          "asset://localhost/new.png",
        ),
      );
      notify(true);
      expect(image.getAttribute("src")).toBe("/fixture/图-25.png");
      const stale = image.onerror;
      notify(false);
      expect(image.hasAttribute("src")).toBe(false);
      notify(true);
      stale?.call(image, new Event("error"));
      expect(image.hidden).toBe(false);
      fireEvent.click(image);
      expect(open).toHaveBeenCalledWith(
        expect.objectContaining({
          reference: "./图-25.png",
          gallery: expect.objectContaining({ index: 25 }),
        }),
      );
      fireEvent.error(image);
      expect(screen.getByRole("button", { name: "删除引用" })).toBeVisible();
      notify(false);
      notify(true);
      expect(screen.getByRole("button", { name: "删除引用" })).toBeVisible();
      expect(view.state.doc).toBe(doc);
      expect(view.state.selection.eq(selection)).toBe(true);
      expect(scroller.scrollTop).toBe(top);
      expect(undo(view.state, view.dispatch)).toBe(false);
      expect(change).not.toHaveBeenCalled();
      unmount();
      notify(true);
      expect(callbacks.size).toBe(0);
      expect(image.hasAttribute("src")).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("never requests the old relative URL from the new folder during a move", async () => {
    const findView = captureView();
    const resolve = vi.spyOn(imageSources, "resolveMarkdownImageSource");
    const onChange = vi.fn();
    const editor = (path: string, src: string, imageBase?: string) => (
      <VisualMarkdownEditor
        autofocus={false}
        documentId={path}
        imageBase={imageBase}
        instanceId="tab"
        editorKey={1}
        onChange={onChange}
        value={`![Chart](${src})`}
      />
    );
    const { container, rerender } = render(editor("/old/a.md", "chart.png"));
    const view = await findView(container);
    rerender(editor("/a.md", "chart.png", "/old/a.md"));
    rerender(editor("/a.md", "old/chart.png"));
    expect(resolve).not.toHaveBeenCalledWith("/a.md", "chart.png");
    expect(resolve).toHaveBeenCalledWith("/a.md", "old/chart.png");
    expect(container.querySelector("img")).toHaveAttribute("src", "/old/chart.png");
    expect(await findView(container)).toBe(view);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("restores images with and without titles after navigating away and back", async () => {
    const cache = new VisualDocumentCache();
    const remember = vi.spyOn(cache, "remember");
    const onChange = vi.fn();
    const note = (
      <VisualMarkdownEditor
        autofocus={false}
        documentId="/new/b.md"
        visualDocumentCache={cache}
        onChange={onChange}
        value={'![](img/a.png)\n\n![Chart](b.png "Title")\n'}
      />
    );
    const first = render(note);
    await waitFor(() => expect(remember).toHaveBeenCalled());
    first.unmount();
    const second = render(note);
    await waitFor(() =>
      expect(
        second.container.querySelectorAll<HTMLImageElement>(
          "img[data-visual-image-source]",
        ),
      ).toHaveLength(2),
    );
    expect(
      second.container.querySelectorAll<HTMLImageElement>(
        "img[data-visual-image-source]",
      )[1]?.title,
    ).toBe("Title");
    expect(onChange).not.toHaveBeenCalled();
    second.unmount();
  });

  it("rebinds renamed relative assets without edits or late results from the old base", async () => {
    const findView = captureView();
    let rejectOld!: (error: Error) => void;
    const pending = new Promise<string>((_, reject) => {
      rejectOld = reject;
    });
    vi.spyOn(imageSources, "resolveMarkdownImageSource").mockImplementation(
      (path, source) =>
        "asset://localhost" + path.slice(0, path.lastIndexOf("/") + 1) + source,
    );
    const prepare = vi
      .spyOn(imageSources, "prepareMarkdownImageSource")
      .mockReturnValueOnce(pending)
      .mockResolvedValue("asset://localhost/new/chart.png");
    const onChange = vi.fn();
    const editor = (path: string) => (
      <VisualMarkdownEditor
        autofocus={false}
        documentId={path}
        instanceId="tab"
        editorKey={1}
        onChange={onChange}
        value="![Chart](chart.png)"
      />
    );
    const { container, rerender, unmount } = render(editor("/old/a.md"));
    const view = await findView(container);
    const image = container.querySelector("img")!;
    rerender(editor("/old/b.md"));
    expect(container.querySelector("img")).toBe(image);
    expect(image.dataset.visualImageDocument).toBe("/old/b.md");
    expect(prepare).toHaveBeenCalledTimes(1);
    Object.defineProperties(image, {
      naturalWidth: { value: 640 },
      naturalHeight: { value: 320 },
    });
    rerender(editor("/new/b.md"));
    await act(async () => {
      rejectOld(new Error("old file moved"));
    });
    const fresh = container.querySelector("img")!;
    expect(fresh).not.toBe(image);
    expect(fresh).toHaveAttribute("width", "640");
    expect(fresh).toHaveAttribute("height", "320");
    fireEvent.load(fresh);
    expect(fresh).not.toHaveAttribute("width");
    expect(fresh).not.toHaveAttribute("height");
    expect(fresh.dataset.visualImageDocument).toBe("/new/b.md");
    expect(fresh.getAttribute("src")).toBe("asset://localhost/new/chart.png");
    expect(prepare).toHaveBeenLastCalledWith("/new/b.md", "chart.png");
    expect(await findView(container)).toBe(view);
    expect(onChange).not.toHaveBeenCalled();
    unmount();
  });

  it.each([
    ["zh-CN", "图片不存在或无法加载", "编辑引用…", "删除引用"],
    ["en-US", "Image missing or unavailable", "Edit reference…", "Remove reference"],
  ] as const)(
    "shows an actionable %s placeholder for a missing local image without alt text or document edits",
    async (locale, message, editLabel, removeLabel) => {
      vi.spyOn(imageSources, "resolveMarkdownImageSource").mockReturnValue(
        "asset://localhost/missing.png",
      );
      vi.spyOn(imageSources, "prepareMarkdownImageSource").mockRejectedValue(
        new Error("File does not exist"),
      );
      const onChange = vi.fn();
      const { container } = render(
        <VisualMarkdownEditor
          autofocus={false}
          documentId="/fixtures/missing-image.md"
          locale={locale}
          onChange={onChange}
          value={'![](./missing.png "Original title")\n\nFollowing paragraph.'}
        />,
      );
      expect(await screen.findByText(message)).toBeVisible();
      const placeholder = container.querySelector<HTMLElement>(
        ".visual-markdown-image__placeholder",
      )!;
      expect(placeholder).toBeVisible();
      expect(placeholder).toHaveTextContent("./missing.png");
      expect(within(placeholder).getByRole("button", { name: editLabel })).toBeEnabled();
      expect(within(placeholder).getByRole("button", { name: removeLabel })).toBeEnabled();
      const image = container.querySelector("img")!;
      expect(image.getAttribute("alt")).toBe("");
      expect(image.getAttribute("title")).toBe("Original title");
      expect(image.hasAttribute("src")).toBe(false);
      expect(onChange).not.toHaveBeenCalled();
    },
  );

  it("removes only the failed inline image reference, independent of the caret, with Undo and Redo", async () => {
    const findView = captureView();
    const onChange = vi.fn();
    const onOpenVisual = vi.fn();
    const { container } = render(
      <VisualMarkdownEditor
        autofocus={false}
        documentId="/fixtures/inline-image.md"
        onChange={onChange}
        onOpenVisual={onOpenVisual}
        value={
          "Before ![](./missing.png) after.\n\n![Keep](./keep.png)\n\nCaret elsewhere."
        }
      />,
    );
    const view = await findView(container);
    const original = view.state.doc;
    act(() => {
      view.dispatch(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)));
    });
    const failedImage = container.querySelector<HTMLImageElement>(
      '[data-visual-image-reference="./missing.png"]',
    )!;
    fireEvent.error(failedImage);
    expect(
      await screen.findByRole("group", { name: "图片不存在或无法加载" }),
    ).toBeVisible();
    expect(onChange).not.toHaveBeenCalled();
    const remove = screen.getByRole("button", { name: "删除引用" });
    fireEvent.mouseDown(remove);
    fireEvent.click(remove);
    expect(onOpenVisual).not.toHaveBeenCalled();
    expect(onChange).toHaveBeenCalledOnce();
    expect(onChange.mock.calls.at(-1)?.[0]).not.toContain("./missing.png");
    expect(onChange.mock.calls.at(-1)?.[0]).toContain("Before  after.");
    expect(onChange.mock.calls.at(-1)?.[0]).toContain("![Keep](./keep.png)");
    expect(onChange.mock.calls.at(-1)?.[0]).toContain("Caret elsewhere.");
    expect(screen.queryByRole("button", { name: "删除引用" })).toBeNull();
    act(() => expect(undo(view.state, view.dispatch)).toBe(true));
    expect(view.state.doc.eq(original)).toBe(true);
    act(() => expect(undo(view.state, view.dispatch)).toBe(false));
    act(() => expect(redo(view.state, view.dispatch)).toBe(true));
    expect(onChange.mock.calls.at(-1)?.[0]).not.toContain("./missing.png");
  });

  it("edits a failed reference from its placeholder and clears the error after changing the source", async () => {
    const findView = captureView();
    const onChange = vi.fn();
    const onOpenVisual = vi.fn();
    const { container } = render(
      <VisualMarkdownEditor
        autofocus={false}
        documentId="/fixtures/edit-image.md"
        onChange={onChange}
        onOpenVisual={onOpenVisual}
        value={'![Original](./missing.png "Original title")\n\nParagraph.'}
      />,
    );
    const view = await findView(container);
    const image = container.querySelector("img")!;
    fireEvent.error(image);
    const edit = await screen.findByRole("button", { name: "编辑引用…" });
    fireEvent.mouseDown(edit);
    fireEvent.click(edit);
    expect(await screen.findByRole("dialog", { name: "编辑图片引用" })).toBeVisible();
    expect(screen.getByRole("textbox", { name: "图片地址" })).toHaveValue("./missing.png");
    expect(onOpenVisual).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("textbox", { name: "图片地址" }), {
      target: { value: "./restored.png" },
    });
    fireEvent.click(screen.getByRole("button", { name: "应用" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const restored = container.querySelector("img")!;
    expect(restored.getAttribute("src")).toBe("/fixtures/restored.png");
    fireEvent.load(restored);
    expect(screen.queryByRole("button", { name: "删除引用" })).toBeNull();
    expect(onChange).toHaveBeenCalledOnce();
    expect(onChange.mock.calls[0]?.[0]).toContain(
      '![Original](./restored.png "Original title")',
    );
    act(() => expect(undo(view.state, view.dispatch)).toBe(true));
    expect(onChange.mock.calls.at(-1)?.[0]).toContain("./missing.png");
  });

  it("ignores stale local preparation failures after a new source and after unmount", async () => {
    const findView = captureView();
    const pending = new Map<
      string,
      { resolve: (value: string) => void; reject: (error: Error) => void }
    >();
    vi.spyOn(imageSources, "resolveMarkdownImageSource").mockImplementation(
      (_document, source) => `asset://localhost/${source}`,
    );
    vi.spyOn(imageSources, "prepareMarkdownImageSource").mockImplementation(
      (_document, source) =>
        new Promise<string>((resolve, reject) => pending.set(source, { resolve, reject })),
    );
    const onChange = vi.fn();
    const { container, unmount } = render(
      <VisualMarkdownEditor
        autofocus={false}
        documentId="/fixtures/late-image.md"
        onChange={onChange}
        value="![](./first.png)"
      />,
    );
    const view = await findView(container);
    const position = imagePosition(view, "./first.png");
    act(() =>
      view.dispatch(
        view.state.tr.setNodeMarkup(position, undefined, {
          src: "./second.png",
          alt: "",
          title: "",
        }),
      ),
    );
    onChange.mockClear();
    await act(async () => {
      pending.get("./first.png")!.reject(new Error("Old image missing"));
      pending.get("./second.png")!.resolve("asset://localhost/second.png");
    });
    const image = container.querySelector("img")!;
    fireEvent.load(image);
    expect(image.getAttribute("src")).toBe("asset://localhost/second.png");
    expect(screen.queryByRole("button", { name: "删除引用" })).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
    act(() =>
      view.dispatch(
        view.state.tr.setNodeMarkup(position, undefined, {
          src: "./third.png",
          alt: "",
          title: "",
        }),
      ),
    );
    onChange.mockClear();
    unmount();
    await act(async () => pending.get("./third.png")!.reject(new Error("Unmounted image")));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("keeps successfully loaded images free of placeholder controls and preserves preview behavior", async () => {
    const onChange = vi.fn();
    const onOpenVisual = vi.fn();
    const { container } = render(
      <VisualMarkdownEditor
        autofocus={false}
        documentId="/fixtures/loaded-image.md"
        onChange={onChange}
        onOpenVisual={onOpenVisual}
        value="![Loaded](./loaded.png)"
      />,
    );
    const image = await waitFor(() => {
      const node = container.querySelector("img");
      expect(node).toBeTruthy();
      return node!;
    });
    expect(container.querySelector(".visual-markdown-image__placeholder")).toBeNull();
    fireEvent.error(image);
    expect(screen.getByRole("button", { name: "删除引用" })).toBeVisible();
    fireEvent.load(image);
    expect(container.querySelector(".visual-markdown-image__placeholder")).toBeNull();
    expect(image).toBeVisible();
    fireEvent.click(image);
    expect(onOpenVisual).toHaveBeenCalledWith(
      expect.objectContaining({ source: "/fixtures/loaded.png", kind: "image" }),
    );
    expect(onChange).not.toHaveBeenCalled();
  });

  it("keeps the failure visible while editing other text or the image description", async () => {
    const findView = captureView();
    vi.spyOn(imageSources, "resolveMarkdownImageSource").mockReturnValue(
      "asset://localhost/missing.png",
    );
    const prepare = vi
      .spyOn(imageSources, "prepareMarkdownImageSource")
      .mockRejectedValue(new Error("Missing fixture"));
    const onChange = vi.fn();
    const { container } = render(
      <VisualMarkdownEditor
        autofocus={false}
        documentId="/fixtures/still-missing.md"
        onChange={onChange}
        value="![](./missing.png)\n\nEditable paragraph."
      />,
    );
    const view = await findView(container);
    expect(await screen.findByText("图片不存在或无法加载")).toBeVisible();
    expect(onChange).not.toHaveBeenCalled();
    act(() =>
      view.dispatch(view.state.tr.insertText(" Added", view.state.doc.content.size - 1)),
    );
    const position = imagePosition(view, "./missing.png");
    act(() =>
      view.dispatch(
        view.state.tr.setNodeMarkup(position, undefined, {
          ...view.state.doc.nodeAt(position)!.attrs,
          alt: "Updated description",
        }),
      ),
    );
    expect(screen.getByText("图片不存在或无法加载")).toBeVisible();
    expect(prepare).toHaveBeenCalledOnce();
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange.mock.calls.at(-1)?.[0]).toContain(
      "![Updated description](./missing.png)",
    );
    expect(onChange.mock.calls.at(-1)?.[0]).not.toContain("图片不存在");
  });
});
