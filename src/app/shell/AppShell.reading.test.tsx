import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CodeFilePreviewProps } from "../../features/code-preview/CodeFilePreview";
import type { MarkdownEditorProps } from "../../features/editor/MarkdownEditor";
import * as localVersions from "../../features/local-history/versions";
import { SESSION_SNAPSHOT_STORAGE_KEY } from "../../features/session-restore/sessionSnapshot";
import type {
  DesktopAdapter,
  OpenDocumentResult,
  WorkspaceNode,
} from "../../infrastructure/tauri/desktopAdapter";
import { AppSettingsProvider } from "../settings";
import { AppShell } from "./AppShell";

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    destroy: async () => undefined,
    onCloseRequested: async () => () => undefined,
  }),
}));

// Exercise the real Shell's mode, document, navigation and persistence wiring.
// Editor transaction/IME protection is covered by ReadingCodeSurfaces.dom.test.
vi.mock("../../features/editor/MarkdownEditor", () => ({
  MarkdownEditor: (props: MarkdownEditorProps) => (
    <textarea
      aria-label={`Markdown body ${props.documentId}`}
      data-mode={props.presentationMode}
      data-read-only={String(props.readOnly)}
      data-typing-hints={String(props.showTypingHints)}
      readOnly={props.readOnly}
      onChange={(event) => props.onChange(event.currentTarget.value)}
      value={props.value}
    />
  ),
}));

vi.mock("../../features/code-preview/CodeFilePreview", () => ({
  CodeFilePreview: (props: CodeFilePreviewProps) => (
    <textarea
      aria-label={`Code body ${props.path}`}
      data-read-only={String(props.readOnly)}
      readOnly={props.readOnly || !props.editable}
      onChange={(event) => props.onChange?.(event.currentTarget.value)}
      value={props.content}
    />
  ),
}));

const ROOT = "/reading-fixtures";
const GUIDE = `${ROOT}/guide.md`;
const SECOND = `${ROOT}/second.md`;
const CODE = `${ROOT}/example.txt`;

class ReadingAdapter implements DesktopAdapter {
  readonly kind = "tauri" as const;
  readonly contents = new Map([
    [GUIDE, "# Guide\n\nOriginal note.\n"],
    [SECOND, "# Second\n\nAnother note.\n"],
    [CODE, "first\nsecond\n"],
  ]);
  readonly pickWorkspace = vi.fn(async () => ({ path: ROOT, name: "Reading fixtures" }));
  readonly pickDocument = vi.fn(async () => ({ path: GUIDE, name: "guide.md" }));
  readonly listWorkspace = vi.fn(async (): Promise<WorkspaceNode[]> =>
    [...this.contents.keys()].map((path) => ({
      path,
      relativePath: path.slice(ROOT.length + 1),
      name: path.slice(ROOT.length + 1),
      kind: path.endsWith(".md") ? "markdown" : "text",
    })),
  );
  readonly openDocument = vi.fn(async (path: string): Promise<OpenDocumentResult> => {
    const content = this.contents.get(path);
    if (content === undefined) throw new Error("Missing reading fixture");
    return {
      status: "editable",
      path,
      content,
      mode: "normal",
      documentKind: path.endsWith(".md") ? "markdown" : "text",
      language: path.endsWith(".md") ? "markdown" : "text",
      preflight: {
        sizeBytes: content.length,
        longestLineBytes: content.length,
        containsDataImageBase64: false,
      },
    };
  });
  readonly renameWorkspaceEntry = vi.fn(
    async (_root: string, path: string, name: string) => {
      const renamed = ROOT + "/" + name;
      this.contents.set(renamed, this.contents.get(path)!);
      this.contents.delete(path);
      return { path: renamed, diskRevision: "renamed-revision" };
    },
  );
  readonly saveDocument = vi.fn(async (path: string, content: string) => {
    this.contents.set(path, content);
    return { path, bytesWritten: content.length };
  });
  async revealInFileManager() {}
  async moveWorkspaceEntryToTrash() {}
  async createWorkspaceTextFile(): Promise<never> {
    throw new Error("Not used");
  }
  async previewLocalFile(): Promise<never> {
    throw new Error("Not used");
  }
  async saveDocumentAs(): Promise<never> {
    throw new Error("Not used");
  }
  async saveClipboardImage(): Promise<never> {
    throw new Error("Not used");
  }
}

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

function mount(adapter = new ReadingAdapter()) {
  return {
    ...render(
      <AppSettingsProvider initialSettings={{ locale: "zh-CN" }}>
        <AppShell adapter={adapter} />
      </AppSettingsProvider>,
    ),
    adapter,
  };
}

function readingButton(name: "阅读" | "编辑") {
  return within(screen.getByRole("group", { name: "阅读模式" })).getByRole("button", {
    name,
  });
}

async function setup(adapter?: ReadingAdapter) {
  const result = mount(adapter);
  const sidebar = screen.getByRole("complementary", { name: "工作区侧栏" });
  fireEvent.click(within(sidebar).getByRole("button", { name: "打开工作区" }));
  await within(sidebar).findByRole("button", { name: "guide.md" });
  return { ...result, sidebar };
}

async function open(sidebar: HTMLElement, name: string) {
  fireEvent.click(within(sidebar).getByRole("button", { name }));
  return screen.findByRole("textbox", {
    name: `${name.endsWith(".md") ? "Markdown" : "Code"} body ${ROOT}/${name}`,
  });
}

describe("AppShell reading mode", () => {
  it("opens typography directly and preserves the active draft and its selection", async () => {
    const { sidebar } = await setup();
    const body = (await open(sidebar, "guide.md")) as HTMLTextAreaElement;
    fireEvent.change(body, { target: { value: "正在编辑草稿" } });
    body.setSelectionRange(1, 4);
    fireEvent.click(screen.getByRole("button", { name: "阅读与排版" }));
    expect(await screen.findByRole("heading", { name: "阅读与排版" })).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(body.isConnected).toBe(true);
    expect([body.value, body.selectionStart, body.selectionEnd]).toEqual([
      "正在编辑草稿",
      1,
      4,
    ]);
  });

  it("skips modal lookups for ordinary typing but still protects shortcuts", () => {
    mount();
    const query = vi.spyOn(document, "querySelector");
    try {
      fireEvent.keyDown(window, { key: "a" });
      fireEvent.keyDown(window, { key: "Process", keyCode: 229, ctrlKey: true });
      expect(query).not.toHaveBeenCalledWith(expect.stringContaining("aria-modal"));
      fireEvent.keyDown(window, { key: "Escape" });
      expect(query).toHaveBeenCalledWith(expect.stringContaining("aria-modal"));
    } finally {
      query.mockRestore();
    }
  });

  it.each(["切换工作区", "更多操作"])(
    "opens an unselected cleanup preview for the active workspace from %s",
    async (name) => {
      const scanUnusedImages = vi.fn().mockResolvedValue({
        documents: 1,
        files: [{ path: ROOT + "/图.png", revision: "1", size: 1024 }],
      });
      const trashUnusedImages = vi.fn();
      const adapter = Object.assign(new ReadingAdapter(), {
        scanUnusedImages,
        trashUnusedImages,
      });
      mount(adapter);
      fireEvent.click(
        within(screen.getByRole("complementary", { name: "工作区侧栏" })).getByRole(
          "button",
          { name: "打开工作区" },
        ),
      );
      await screen.findByRole("button", { name: "guide.md" });
      fireEvent.click(screen.getByRole("button", { name }));
      fireEvent.click(
        screen.getByRole("menuitem", { name: /清理未引用图片.*Reading fixtures/ }),
      );
      const dialog = within(await screen.findByRole("dialog", { name: "清理未引用图片" }));
      expect(dialog.getByText(ROOT)).toBeVisible();
      expect(await dialog.findByRole("checkbox", { name: "图.png" })).not.toBeChecked();
      expect(scanUnusedImages).toHaveBeenCalledWith(
        expect.objectContaining({ roots: [ROOT] }),
      );
      fireEvent.click(dialog.getByText("关闭"));
      expect(trashUnusedImages).not.toHaveBeenCalled();
    },
  );

  it("finds nested actions, skips disabled matches and never runs a composing Enter", async () => {
    const { sidebar } = await setup();
    const body = await open(sidebar, "guide.md");
    const button = screen.getByRole("button", { name: "更多操作" });
    fireEvent.click(button);
    const field = screen.getByRole("combobox", { name: "搜索操作" });
    expect(field).toHaveFocus();
    const search = (value: string) => fireEvent.change(field, { target: { value } });
    search("导航");
    const results = within(screen.getByRole("listbox", { name: "搜索操作" }));
    const options = results.getAllByRole("option");
    expect(options).toHaveLength(4);
    expect(options.at(-1)).toBeDisabled();
    fireEvent.keyDown(field, { key: "ArrowUp" });
    expect(field).toHaveAttribute("aria-activedescendant", options[2]!.id);
    search("恢复标签");
    expect(results.getByRole("option")).toBeDisabled();
    fireEvent.keyDown(field, { key: "Enter" });
    expect(field).toHaveFocus();
    search("找文件");
    for (const init of [{ isComposing: true }, { keyCode: 229 }, { repeat: true }])
      fireEvent.keyDown(field, { key: "Enter", ...init });
    expect(field).toHaveFocus();
    fireEvent.keyDown(field, { key: "Escape", isComposing: true });
    expect(field).toHaveValue("找文件");
    fireEvent.keyDown(field, { key: "Escape" });
    expect(field).toHaveValue("");
    fireEvent.keyDown(field, { key: "ArrowDown" });
    const first = screen.getByRole("menuitem", { name: "新建" });
    expect(first).toHaveFocus();
    fireEvent.keyDown(first, { key: "/" });
    expect(field).toHaveFocus();
    search("not-a-menu-action");
    fireEvent.keyDown(field, { key: "Enter" });
    expect(results.getByText("未找到相关操作")).toBeVisible();
    search("快捷键");
    fireEvent.keyDown(field, { key: "Enter" });
    expect(screen.getByRole("dialog", { name: "使用帮助" })).toBeVisible();
    expect(body).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "搜索操作" })).toBeNull();
  });

  it("offers settings shortcuts only when searching More", async () => {
    const adapter = Object.assign(new ReadingAdapter(), {
      scanUnusedImages: vi.fn(),
      trashUnusedImages: vi.fn(),
    });
    const { sidebar } = await setup(adapter);
    await open(sidebar, "example.txt");
    for (const [word, section] of [
      ["自动保存", "文件与保存"],
      ["收藏", "通用"],
      ["图片保存位置", "图片与附件"],
    ] as const) {
      fireEvent.click(screen.getByRole("button", { name: "更多操作" }));
      expect(screen.queryByRole("menuitem", { name: word })).toBeNull();
      const input = screen.getByRole("combobox", { name: "搜索操作" });
      fireEvent.change(input, { target: { value: word } });
      fireEvent.keyDown(input, { key: "Enter" });
      expect(screen.getByRole("tab", { name: section, selected: true })).toBeVisible();
      fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    }
    fireEvent.click(screen.getByRole("button", { name: "更多操作" }));
    fireEvent.change(screen.getByRole("combobox", { name: "搜索操作" }), {
      target: { value: "图片清理" },
    });
    expect(screen.getByRole("option", { name: /清理未引用图片/ })).toBeVisible();
    expect(adapter.scanUnusedImages).not.toHaveBeenCalled();
    expect(adapter.trashUnusedImages).not.toHaveBeenCalled();
  });

  it("keeps reading mode and export restrictions when filtering and clears the query on close", async () => {
    const { sidebar } = await setup();
    await open(sidebar, "example.txt");
    fireEvent.click(readingButton("阅读"));
    const button = screen.getByRole("button", { name: "更多操作" });
    fireEvent.click(button);
    const field = screen.getByRole("combobox", { name: "搜索操作" });
    for (const value of ["保存", "新建", "模板"]) {
      fireEvent.change(field, { target: { value } });
      expect(screen.queryByRole("option")).toBeNull();
    }
    fireEvent.change(field, { target: { value: "导出 pdf" } });
    expect(screen.getByRole("option", { name: /PDF/ })).toBeDisabled();
    fireEvent.keyDown(field, { key: "Enter" });
    fireEvent.keyDown(field, { key: "Escape" });
    expect(field).toHaveFocus();
    fireEvent.keyDown(field, { key: "Escape" });
    expect(button).toHaveFocus();
    fireEvent.click(button);
    const reopened = screen.getByRole("combobox", { name: "搜索操作" });
    expect(reopened).toHaveValue("");
    expect(fireEvent.keyDown(reopened, { key: "Tab" })).toBe(false);
    expect(button).toHaveFocus();
    expect(reopened).not.toBeInTheDocument();
  });

  it("keeps submenu navigation local and returns to the same command", async () => {
    await setup();
    fireEvent.click(screen.getByRole("button", { name: "更多操作" }));
    const branch = screen.getByRole("menuitem", { name: "查找与导航" });
    fireEvent.keyDown(branch, { key: "ArrowRight" });
    const submenu = screen.getByRole("menu", { name: "查找与导航" });
    expect(within(submenu).getAllByRole("menuitem")[0]).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(branch).toHaveFocus();
    expect(branch).toHaveAttribute("aria-expanded", "false");
  });
  it("places a bottom flyout to the left and dismisses it when its row scrolls away", async () => {
    await setup();
    fireEvent.click(screen.getByRole("button", { name: "更多操作" }));
    const parent = screen.getByRole("menu", { name: "更多操作" });
    const trigger = within(parent).getByRole("menuitem", { name: "帮助与关于" });
    const initialTop = parent.scrollTop;
    const measure = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: HTMLElement) {
        if (this === parent)
          return new DOMRect(innerWidth - 284, 40, 274, innerHeight - 48);
        if (this === trigger)
          return new DOMRect(innerWidth - 276, innerHeight - 46, 258, 32);
        return new DOMRect(0, 0, 208, 100);
      });
    try {
      fireEvent.keyDown(trigger, { key: "ArrowLeft", isComposing: true });
      expect(trigger).toHaveAttribute("aria-expanded", "false");
      fireEvent.keyDown(trigger, { key: "ArrowLeft" });
      const flyout = screen.getByRole("menu", { name: "帮助与关于" });
      expect(trigger).toHaveAttribute("aria-controls", flyout.id);
      expect(parseFloat(flyout.style.top) + 100).toBe(innerHeight - 8);
      expect(parseFloat(flyout.style.left) + 208).toBeLessThan(innerWidth - 276);
      expect(parent.scrollTop).toBe(initialTop);
      vi.spyOn(trigger, "getBoundingClientRect").mockReturnValue(
        new DOMRect(0, -40, 240, 32),
      );
      fireEvent.scroll(parent);
      expect(trigger).toHaveFocus();
      expect(trigger).toHaveAttribute("aria-expanded", "false");
    } finally {
      measure.mockRestore();
    }
  });

  it("navigates the more menu without stealing composition or losing the trigger", async () => {
    await setup();
    const trigger = screen.getByRole("button", { name: "更多操作" });
    trigger.focus();
    fireEvent.keyDown(trigger, { key: "ArrowDown", isComposing: true });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    const items = within(screen.getByRole("menu", { name: "更多操作" }))
      .getAllByRole("menuitem")
      .filter((item) => !item.hasAttribute("disabled"));
    expect(items[0]).toHaveFocus();
    fireEvent.keyDown(items[0]!, { key: "ArrowUp" });
    expect(items.at(-1)).toHaveFocus();
    fireEvent.keyDown(items.at(-1)!, { key: "Home" });
    expect(items[0]).toHaveFocus();
    fireEvent.keyDown(items[0]!, { key: "Escape" });
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });
  it("finds unsaved incoming links and reuses the draft without writing it", async () => {
    const { sidebar, adapter, container } = await setup();
    const draft = await open(sidebar, "second.md");
    const value = "# Draft\n\nSee [guide](guide.md#x)\n\n`[fake](guide.md)`";
    fireEvent.change(draft, { target: { value } });
    await open(sidebar, "guide.md");
    fireEvent.click(within(sidebar).getByRole("button", { name: "反向引用" }));
    const dialog = within(await screen.findByRole("dialog", { name: "反向引用" }));
    const link = await dialog.findByRole("button", { name: /second.md · 第 3 行 · 草稿/ });
    expect(dialog.getByRole("status")).toHaveTextContent("1 处引用");
    fireEvent.click(link);
    expect(
      await screen.findByRole("textbox", { name: "Markdown body " + SECOND }),
    ).toHaveValue(value);
    expect(container.querySelectorAll(".tab-rail__dirty")).toHaveLength(1);
    expect(adapter.saveDocument).not.toHaveBeenCalled();
  });
  async function renameGuide(sidebar: HTMLElement) {
    fireEvent.keyDown(within(sidebar).getByRole("button", { name: "guide.md" }), {
      key: "F2",
    });
    const field = within(sidebar).getByLabelText("重命名");
    fireEvent.change(field, { target: { value: "新 文件" } });
    fireEvent.click(within(sidebar).getByRole("button", { name: "确定" }));
    return within(await screen.findByRole("dialog", { name: "同步更新相关链接？" }));
  }

  it("cancels before the disk rename, or renames alone without changing references", async () => {
    const { sidebar, adapter } = await setup();
    const original = "[guide](guide.md#x)";
    adapter.contents.set(SECOND, original);
    const review = await renameGuide(sidebar);
    fireEvent.click(review.getByRole("button", { name: "取消" }));
    expect(adapter.renameWorkspaceEntry).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const again = await renameGuide(sidebar);
    fireEvent.click(again.getByRole("button", { name: "仅重命名" }));
    await waitFor(() => expect(adapter.contents.has(GUIDE)).toBe(false));
    expect(adapter.contents.get(SECOND)).toBe(original);
    expect(adapter.saveDocument).not.toHaveBeenCalled();
  });
  it("updates selected clean notes and preserves an unsaved draft without saving its other edits", async () => {
    const { sidebar, adapter } = await setup();
    const original = adapter.contents.get(SECOND);
    const second = await open(sidebar, "second.md");
    const draft = "unsaved [link](guide.md)";
    fireEvent.change(second, { target: { value: draft } });
    adapter.contents.set(GUIDE, "[self](./guide.md#heading)");
    const initialOpen = adapter.openDocument.getMockImplementation()!;
    adapter.openDocument.mockImplementation(async (path) => {
      const value = await initialOpen(path);
      return path.endsWith("/新 文件.md")
        ? { ...value, diskRevision: "renamed-revision" }
        : value;
    });
    const review = await renameGuide(sidebar);
    expect(review.getByText("仅更新草稿")).toBeVisible();
    fireEvent.click(review.getByRole("button", { name: "重命名并更新（2）" }));
    await waitFor(() => expect(second).toHaveValue("unsaved [link](新%20文件.md)"));
    expect(adapter.contents.get(SECOND)).toBe(original);
    expect(adapter.contents.get(ROOT + "/新 文件.md")).toBe(
      "[self](./新%20文件.md#heading)",
    );
    expect(adapter.saveDocument).toHaveBeenCalledTimes(1);
  });
  it("reports a stale file without overwriting edits made while reviewing", async () => {
    const { sidebar, adapter } = await setup();
    adapter.contents.set(SECOND, "[guide](guide.md)");
    const review = await renameGuide(sidebar);
    adapter.contents.set(SECOND, "new on disk");
    fireEvent.click(review.getByRole("button", { name: "重命名并更新（1）" }));
    const failure = await screen.findByRole("dialog", { name: "已重命名，部分链接未更新" });
    expect(within(failure).getByText("second.md")).toBeVisible();
    expect(adapter.contents.get(SECOND)).toBe("new on disk");
    expect(adapter.saveDocument).not.toHaveBeenCalled();
  });
  it("never writes links when the native rename is rejected", async () => {
    const { sidebar, adapter } = await setup();
    adapter.contents.set(SECOND, "[guide](guide.md)");
    adapter.renameWorkspaceEntry.mockRejectedValueOnce({ code: "alreadyExists" });
    const review = await renameGuide(sidebar);
    fireEvent.click(review.getByRole("button", { name: "重命名并更新（1）" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(adapter.contents.has(GUIDE)).toBe(true);
    expect(adapter.contents.get(SECOND)).toBe("[guide](guide.md)");
    expect(adapter.saveDocument).not.toHaveBeenCalled();
  });
  it("skips transient long visual pages during rapid activation and restores the last tab", async () => {
    const { sidebar, adapter, container } = await setup();
    const text = "长文".repeat(13000);
    adapter.contents.set(GUIDE, text);
    adapter.contents.set(SECOND, text + "。");
    fireEvent.doubleClick(within(sidebar).getByRole("button", { name: "guide.md" }));
    await screen.findByLabelText("Markdown body " + GUIDE);
    fireEvent.doubleClick(within(sidebar).getByRole("button", { name: "second.md" }));
    await screen.findByLabelText("Markdown body " + SECOND);
    const rail = within(screen.getByRole("navigation", { name: "文档标签页" }));
    const clock = vi.spyOn(performance, "now").mockReturnValue(100);
    fireEvent.click(rail.getByTitle(GUIDE));
    expect(screen.getByLabelText("Markdown body " + GUIDE)).toBeVisible();
    clock.mockReturnValue(224);
    fireEvent.click(rail.getByTitle(SECOND));
    expect(screen.getByLabelText("Markdown body " + SECOND)).toBeVisible();
    clock.mockReturnValue(347);
    fireEvent.click(rail.getByTitle(GUIDE));
    expect(screen.getByLabelText("Markdown body " + GUIDE)).toBeVisible();
    clock.mockReturnValue(395);
    fireEvent.click(rail.getByTitle(SECOND));
    expect(screen.queryByLabelText("Markdown body " + SECOND)).toBeNull();
    expect(container.querySelector(".editor-loading")).toHaveTextContent("second.md");
    clock.mockRestore();
    expect(await screen.findByLabelText("Markdown body " + SECOND)).toHaveValue(
      text + "。",
    );
    expect(screen.queryByLabelText("未保存")).toBeNull();
  });

  it("retains dirty text across rename and saves only the new path with the new revision", async () => {
    vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
    const { sidebar, adapter } = await setup();
    const body = await open(sidebar, "guide.md");
    fireEvent.change(body, { target: { value: "# 保留修改" } });
    fireEvent.click(readingButton("阅读"));
    fireEvent.keyDown(within(sidebar).getByRole("button", { name: "guide.md" }), {
      key: "F2",
    });
    const input = within(sidebar).getByLabelText("重命名");
    fireEvent.change(input, { target: { value: "新文档" } });
    fireEvent.click(within(sidebar).getByRole("button", { name: "确定" }));
    const path = ROOT + "/新文档.md";
    expect(await screen.findByLabelText("Markdown body " + path)).toHaveValue("# 保留修改");
    expect(adapter.contents.get(path)).toContain("Original note");
    expect(adapter.contents.has(GUIDE)).toBe(false);
    expect(screen.getByLabelText("未保存")).toBeVisible();
    fireEvent.keyDown(window, { key: "s", metaKey: true });
    await waitFor(() =>
      expect(adapter.saveDocument).toHaveBeenCalledWith(
        path,
        "# 保留修改",
        "renamed-revision",
      ),
    );
    expect(adapter.contents.has(GUIDE)).toBe(false);
    expect(adapter.contents.get(path)).toBe("# 保留修改");
  });

  it("adds a standalone note's folder alongside an unrelated workspace in reading mode", async () => {
    const { sidebar, adapter } = await setup();
    const path = "/reading-fixtures-extra/中文.md";
    adapter.contents.set(path, "# Standalone");
    adapter.pickDocument.mockResolvedValueOnce({ path, name: "中文.md" });
    adapter.listWorkspace.mockResolvedValueOnce([
      { kind: "markdown", name: "中文.md", relativePath: "中文.md", path },
    ]);
    fireEvent.click(readingButton("阅读"));
    fireEvent.keyDown(window, { key: "o", ctrlKey: true });
    const body = await screen.findByLabelText("Markdown body " + path);
    fireEvent.contextMenu(within(screen.getByRole("navigation")).getByTitle(path));
    fireEvent.click(screen.getByRole("menuitem", { name: "将所在文件夹打开为工作区" }));
    expect(
      await within(sidebar).findByRole("button", { name: "中文.md", current: "page" }),
    ).toBeVisible();
    expect(within(sidebar).getByRole("button", { name: "guide.md" })).toBeVisible();
    expect(adapter.listWorkspace).toHaveBeenLastCalledWith("/reading-fixtures-extra");
    expect(body).toHaveAttribute("readonly");
    expect(adapter.saveDocument).not.toHaveBeenCalled();
  });

  it("skips ordinary saves of clean reading pages and still saves an existing dirty draft", async () => {
    vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
    const { sidebar, adapter } = await setup();
    const body = await open(sidebar, "guide.md");
    fireEvent.click(readingButton("阅读"));
    expect(screen.getByRole("button", { name: "新建标签页" })).toBeDisabled();
    fireEvent.keyDown(window, { key: "n", metaKey: true, code: "KeyN" });
    expect(screen.getByLabelText("Markdown body " + GUIDE)).toBe(body);
    expect(screen.queryByText(/未命名-1.md/)).toBeNull();
    fireEvent.keyDown(window, { key: "s", metaKey: true });
    await act(async () => Promise.resolve());
    expect(adapter.saveDocument).not.toHaveBeenCalled();
    fireEvent.click(readingButton("编辑"));
    fireEvent.change(body, { target: { value: "# Draft entered before reading" } });
    expect(screen.getByLabelText("未保存")).toBeVisible();
    fireEvent.click(readingButton("阅读"));
    fireEvent.keyDown(window, { key: "s", metaKey: true });
    await waitFor(() => expect(adapter.saveDocument).toHaveBeenCalledOnce());
    expect(adapter.contents.get(GUIDE)).toBe("# Draft entered before reading");
    await waitFor(() => expect(screen.queryByLabelText("未保存")).not.toBeInTheDocument());
    expect(body).toHaveAttribute("readonly");
    expect(readingButton("阅读")).toHaveAttribute("aria-pressed", "true");
  });

  it("preserves the current source surface and dirty draft, and blocks surface shortcuts until editing resumes", async () => {
    const { sidebar, adapter } = await setup();
    const body = await open(sidebar, "guide.md");
    expect(screen.queryByRole("button", { name: "编辑" })).toBeNull();
    expect(readingButton("阅读")).toHaveAttribute("aria-pressed", "false");
    expect(body).toHaveAttribute("data-mode", "visual");
    expect(body).toHaveAttribute("data-read-only", "false");
    fireEvent.click(screen.getByRole("button", { name: "源码" }));
    expect(body).toHaveAttribute("data-mode", "source");
    fireEvent.change(body, { target: { value: "# Existing unsaved draft" } });
    expect(screen.getByLabelText("未保存")).toBeVisible();

    fireEvent.click(readingButton("阅读"));
    expect(readingButton("阅读")).toHaveAttribute("aria-pressed", "true");
    expect(readingButton("编辑")).toHaveAttribute("aria-pressed", "false");
    expect(body).toHaveAttribute("data-read-only", "true");
    expect(body).toHaveAttribute("readonly");
    expect(body).toHaveAttribute("data-typing-hints", "false");
    expect(body).toHaveAttribute("data-mode", "source");
    expect(body).toHaveValue("# Existing unsaved draft");
    expect(screen.getByLabelText("未保存")).toBeVisible();
    expect(screen.queryByRole("button", { name: "源码" })).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: "/", ctrlKey: true });
    fireEvent.keyDown(window, { key: "/", metaKey: true });
    expect(body).toHaveAttribute("data-mode", "source");
    expect(adapter.saveDocument).not.toHaveBeenCalled();
    expect(adapter.contents.get(GUIDE)).toBe("# Guide\n\nOriginal note.\n");

    fireEvent.click(readingButton("编辑"));
    expect(screen.getByRole("textbox", { name: `Markdown body ${GUIDE}` })).toBe(body);
    expect(body).not.toHaveAttribute("readonly");
    expect(body).toHaveAttribute("data-mode", "source");
    expect(body).toHaveValue("# Existing unsaved draft");
    expect(screen.queryByRole("button", { name: "源码" })).toBeNull();
    expect(screen.getByRole("button", { name: "可视" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "可视" }));
    expect(body).toHaveAttribute("data-mode", "visual");
  });

  it("offers the previous saved body only after a successful write, restoring to a new draft", async () => {
    vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
    const remember = vi.spyOn(localVersions, "rememberPrevious").mockResolvedValue();
    vi.spyOn(localVersions, "versions").mockResolvedValue([
      { path: GUIDE, id: 1, date: 10, bytes: 20 },
    ]);
    vi.spyOn(localVersions, "restore").mockResolvedValue("历史内容");
    const clear = vi.spyOn(localVersions, "clearVersions").mockResolvedValue();
    const { sidebar, adapter } = await setup();
    const original = adapter.contents.get(GUIDE);
    const body = await open(sidebar, "guide.md");
    fireEvent.change(body, { target: { value: "新版" } });
    expect(remember).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "s", metaKey: true });
    await waitFor(() =>
      expect(remember).toHaveBeenCalledWith(
        expect.objectContaining({ path: GUIDE, savedText: original }),
      ),
    );
    const dialog = async () => {
      fireEvent.click(screen.getByRole("button", { name: "更多操作" }));
      fireEvent.click(screen.getByText("本篇工具"));
      fireEvent.click(screen.getByText("本机历史版本…"));
      return within(await screen.findByRole("dialog", { name: "本机历史版本" }));
    };
    const first = await dialog();
    fireEvent.click(await first.findByRole("button", { name: /guide\.md/u }));
    await first.findByText("历史内容");
    fireEvent.click(first.getByText("恢复为新草稿"));
    expect(await screen.findByDisplayValue("历史内容")).toHaveAttribute(
      "data-mode",
      "source",
    );
    expect(adapter.contents.get(GUIDE)).toBe("新版");
    expect(adapter.saveDocument).toHaveBeenCalledTimes(1);
    const second = await dialog();
    await waitFor(() => expect(second.getByText("清除所有版本")).toBeEnabled());
    fireEvent.click(second.getByText("清除所有版本"));
    expect(clear).not.toHaveBeenCalled();
    const confirm = second.getByText("确认清除全部");
    expect(fireEvent.mouseDown(confirm, { button: 0 })).toBe(false);
    fireEvent.click(confirm);
    await waitFor(() => expect(clear).toHaveBeenCalledOnce());
  });

  it("locks one tab across a split without changing the global mode", async () => {
    const { sidebar } = await setup();
    const guide = await open(sidebar, "guide.md");
    const menu = () =>
      fireEvent.contextMenu(screen.getByTitle(GUIDE), { clientX: 350, clientY: 80 });
    menu();
    fireEvent.click(screen.getByRole("menuitem", { name: "仅此标签只读" }));
    expect(guide).toHaveAttribute("readonly");
    menu();
    fireEvent.click(screen.getByRole("menuitem", { name: "向右分屏" }));
    fireEvent(
      screen.getByRole("region", { name: "编辑分屏 1" }),
      new MouseEvent("pointerdown", { button: 0, bubbles: true }),
    );
    const right = await open(sidebar, "example.txt");
    expect(right).not.toHaveAttribute("readonly");
    fireEvent.click(readingButton("阅读"));
    expect(right).toHaveAttribute("readonly");
    fireEvent.click(readingButton("编辑"));
    expect(right).not.toHaveAttribute("readonly");
    expect(guide).toHaveAttribute("readonly");
    menu();
    fireEvent.click(screen.getByRole("menuitem", { name: "解除标签只读" }));
    expect(guide).not.toHaveAttribute("readonly");
  });
  it("applies reading to newly opened Markdown and code files and all editor groups", async () => {
    const { sidebar, container } = await setup();
    fireEvent.click(readingButton("阅读"));
    const guide = await open(sidebar, "guide.md");
    expect(guide).toHaveAttribute("data-read-only", "true");
    expect(guide).toHaveAttribute("data-mode", "visual");
    const tab = screen.getByRole("navigation", { name: "文档标签页" });
    fireEvent.contextMenu(within(tab).getByTitle(GUIDE), { clientX: 350, clientY: 80 });
    fireEvent.click(screen.getByRole("menuitem", { name: "向右分屏" }));
    const left = screen.getByRole("region", { name: "编辑分屏 1" });
    await screen.findByRole("navigation", { name: "分屏 2 的标签页" });
    expect(screen.getByRole("textbox", { name: `Markdown body ${GUIDE}` })).toBe(guide);
    fireEvent(left, new MouseEvent("pointerdown", { button: 0, bubbles: true }));
    const code = await open(sidebar, "example.txt");
    expect(code).toHaveAttribute("data-read-only", "true");
    expect(container.querySelectorAll(".editor-tab-panel")).toHaveLength(2);
    expect(guide).toHaveAttribute("readonly");
    expect(code).toHaveAttribute("readonly");
    const second = await open(sidebar, "second.md");
    expect(second).toHaveAttribute("data-read-only", "true");
    expect(screen.queryByLabelText("未保存")).not.toBeInTheDocument();
    fireEvent.click(readingButton("编辑"));
    expect(guide).toHaveAttribute("data-read-only", "false");
    expect(second).toHaveAttribute("data-read-only", "false");
    expect(guide).not.toHaveAttribute("readonly");
    expect(second).not.toHaveAttribute("readonly");
  });

  it("restores file and source-surface metadata on relaunch without persisting reading mode", async () => {
    const first = await setup();
    const body = await open(first.sidebar, "guide.md");
    fireEvent.click(screen.getByRole("button", { name: "源码" }));
    fireEvent.click(readingButton("阅读"));
    expect(body).toHaveAttribute("readonly");
    act(() => window.dispatchEvent(new Event("pagehide")));
    const snapshot = localStorage.getItem(SESSION_SNAPSHOT_STORAGE_KEY);
    expect(snapshot).toContain(GUIDE);
    expect(snapshot).not.toContain("readingMode");
    first.unmount();

    const second = mount();
    const restored = await screen.findByRole("textbox", { name: `Markdown body ${GUIDE}` });
    await waitFor(() => expect(second.adapter.openDocument).toHaveBeenCalledWith(GUIDE));
    expect(screen.queryByRole("button", { name: "编辑" })).toBeNull();
    expect(readingButton("阅读")).toHaveAttribute("aria-pressed", "false");
    expect(restored).toHaveAttribute("data-read-only", "false");
    expect(restored).toHaveAttribute("data-mode", "source");
    expect(restored).not.toHaveAttribute("readonly");
  });
});
