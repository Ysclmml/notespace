import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { installControlHints } from "./controlHints";

describe("desktop control hints", () => {
  let dispose: () => void;
  let host: HTMLElement;
  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    dispose = installControlHints();
  });
  afterEach(() => {
    dispose();
    host.remove();
  });

  it("keeps mode hints below their own tab inside the sidebar", () => {
    host.innerHTML =
      '<div class="sidebar"><button data-hint="大纲" class="sidebar__mode-tab"><svg></svg></button></div>';
    const button = host.querySelector("button")!;
    vi.spyOn(button, "getBoundingClientRect").mockReturnValue(new DOMRect(80, 60, 56, 32));
    vi.spyOn(host.firstElementChild!, "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, 0, 268, 700),
    );
    fireEvent.pointerOver(button.firstChild!);
    expect(screen.getByRole("tooltip")).toHaveStyle({ left: "108px", top: "100px" });
  });

  it("shows the shortcut immediately over nested icons without moving selection or focus", () => {
    host.innerHTML =
      '<p>保留选区</p><button data-hint="加粗" aria-label="加粗" data-hint-key="⌘B"><svg></svg></button>';
    const selection = window.getSelection()!;
    selection.selectAllChildren(host.firstChild!);
    const focus = document.activeElement;
    const svg = host.querySelector("svg")!;
    fireEvent.pointerOver(svg);
    const hint = screen.getByRole("tooltip");
    expect(hint).toHaveTextContent("加粗");
    expect(hint.querySelector("kbd")).toHaveTextContent("⌘B");
    expect(document.activeElement).toBe(focus);
    expect(selection.toString()).toBe("保留选区");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("tooltip")).toBeNull();
    selection.removeAllRanges();
  });

  it("keeps hints below a flipped toolbar and measures only a collapsed copy", () => {
    host.innerHTML =
      '<p>不遮挡</p><div class="milkdown-toolbar"><button data-hint="链接"></button></div>';
    const selection = window.getSelection()!;
    selection.selectAllChildren(host.firstChild!);
    const bar = host.querySelector(".milkdown-toolbar")!;
    vi.spyOn(bar, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 155, 200, 38));
    const range = selection.getRangeAt(0);
    const copy = range.cloneRange();
    vi.spyOn(range, "cloneRange").mockReturnValue(copy);
    copy.getBoundingClientRect = () => new DOMRect(160, 121, 0, 20);
    fireEvent.pointerOver(host.querySelector("button")!);
    expect(screen.getByRole("tooltip").style.top).toBe("201px");
    expect(copy.collapsed).toBe(true);
    expect(selection.toString()).toBe("不遮挡");
    selection.removeAllRanges();
  });

  it("keeps the quick-open shortcut from obscuring sidebar navigation", () => {
    host.innerHTML =
      '<button class="quick-shortcut" aria-label="快速打开 Ctrl+K"><svg></svg></button>';
    fireEvent.pointerOver(host.querySelector("svg")!);
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("keeps pickers quiet while leaving toolbar hints away from the selection", () => {
    host.innerHTML =
      '<div class="quick-open"><button aria-label="笔记"></button></div><div class="milkdown-toolbar"><button data-hint="链接"></button></div><div class="workspace-identity-host"><button aria-label="图标与颜色"></button></div>';
    const toolbar = host.children[1]!;
    vi.spyOn(toolbar, "getBoundingClientRect").mockReturnValue(
      new DOMRect(100, 4, 300, 40),
    );
    fireEvent.pointerOver(host.children[0]!.firstChild!);
    expect(screen.queryByRole("tooltip")).toBeNull();
    fireEvent.pointerOver(host.children[2]!.firstChild!);
    expect(screen.queryByRole("tooltip")).toBeNull();
    fireEvent.pointerOver(toolbar.firstChild!);
    expect(screen.getByRole("tooltip").style.left).toBe("408px");
  });

  it("suppresses native titles until leaving, follows updates and cleans up", async () => {
    host.innerHTML = '<button title="收起侧栏" aria-describedby="other">菜单</button>';
    const target = host.querySelector("button")!;
    fireEvent.pointerOver(target);
    expect(screen.getByRole("tooltip")).toHaveTextContent("收起侧栏");
    expect(target.title).toBe("");
    target.title = "展开侧栏";
    await Promise.resolve();
    expect(screen.getByRole("tooltip")).toHaveTextContent("展开侧栏");
    fireEvent.scroll(host);
    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(target.title).toBe("");
    fireEvent.pointerOut(target);
    expect(target.title).toBe("展开侧栏");
    expect(target).toHaveAttribute("aria-describedby", "other");
    fireEvent.pointerOver(target);
    dispose();
    expect(target.title).toBe("展开侧栏");
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("keeps a dismissed hint hidden on title changes and restores the new value", async () => {
    host.innerHTML = '<button title="旧路径">文档</button>';
    const button = host.querySelector("button")!;
    fireEvent.pointerOver(button);
    fireEvent.pointerDown(button);
    button.title = "新路径";
    await Promise.resolve();
    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(button.title).toBe("");
    fireEvent.pointerOut(button);
    expect(button.title).toBe("新路径");
  });

  it("supports keyboard focus, preserves existing descriptions and leaves Markdown alone", () => {
    host.innerHTML =
      '<button aria-label="收藏" data-hint="保存在本机"></button><div class="ProseMirror"><a title="原文">链接</a></div>';
    const target = host.querySelector("button")!;
    target.focus();
    expect(target.getAttribute("aria-describedby")).toBe(screen.getByRole("tooltip").id);
    target.blur();
    expect(target).not.toHaveAttribute("aria-describedby");
    const link = host.querySelector("a")!;
    fireEvent.pointerOver(link);
    expect(link.title).toBe("原文");
    expect(screen.queryByRole("tooltip")).toBeNull();
  });
});
