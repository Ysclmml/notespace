import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { createInitialAppState } from "../../app/state";
import { quickCandidates } from "./quickCandidates";
import { AppSettingsProvider } from "../../app/settings";
import { QuickOpen, type QuickOpenCandidate } from "./QuickOpen";

const files = ["数学/笔记.md", "模型/笔记.md", "笔记.md"].map(
  (relativePath): QuickOpenCandidate => ({
    workspace: { name: "学习", path: "/notes" },
    node: {
      name: "笔记.md",
      path: "/notes/" + relativePath,
      relativePath,
      kind: "markdown",
    },
  }),
);

it("ranks exact paths first, keeps ordered folder hits visible and opens the original path", () => {
  const candidates = [
    "boot/api-sample/services",
    "services/api-sample/src/java/boot",
    "services/boot",
    "services/other/boot",
  ].map((dir) => ({
    workspace: files[0]!.workspace,
    node: {
      ...files[0]!.node,
      relativePath: dir + "/笔记.md",
      path: "/notes/" + dir + "/笔记.md",
    },
  }));
  const list = (q: string) =>
    quickCandidates(createInitialAppState(), candidates, [], q, false);
  expect(list("services\\boot")).toEqual([candidates[2], candidates[1], candidates[3]]);
  expect(list("services/api-sample")).toEqual([candidates[1]]);
  const query = "services/apiSample/boot/笔";
  const open = vi.fn();
  render(
    <AppSettingsProvider storage={null}>
      <QuickOpen
        files={list(query)}
        multipleRoots
        query={query}
        onQuery={vi.fn()}
        onOpen={open}
        onDismiss={vi.fn()}
      />
    </AppSettingsProvider>,
  );
  const option = screen.getByRole("option");
  expect(option.querySelector("small")).toHaveTextContent(
    "学习 / services/api-sample/…/boot",
  );
  expect([...option.querySelectorAll("mark")].map((el) => el.textContent)).toEqual([
    "笔",
    "services",
    "api-sample",
    "boot",
  ]);
  fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
  expect(open).toHaveBeenCalledWith(candidates[1]);
});

it("reports an open failure in the picker and clears it on the next query", async () => {
  const { input, onOpen } = setup();
  onOpen.mockResolvedValueOnce("文件已移动");
  fireEvent.keyDown(input, { key: "Enter" });
  expect(await screen.findByRole("alert")).toHaveTextContent("笔记.md · 文件已移动");
  expect(input).toHaveFocus();
  fireEvent.change(input, { target: { value: "其他" } });
  expect(screen.queryByRole("alert")).toBeNull();
});

it("dismisses a failed open when moving to another file with the same name", async () => {
  const { input, onOpen } = setup();
  onOpen.mockResolvedValueOnce("文件已移动");
  fireEvent.keyDown(input, { key: "Enter" });
  await screen.findByRole("alert");
  fireEvent.keyDown(input, { key: "ArrowDown" });
  expect(screen.queryByRole("alert")).toBeNull();
  fireEvent.keyDown(input, { key: "Enter" });
  expect(onOpen).toHaveBeenLastCalledWith(files[1]);
});

function setup(query = "", onLayouts?: () => void) {
  const onOpen = vi.fn();
  const onQuery = vi.fn();
  const component = (items: QuickOpenCandidate[]) => (
    <AppSettingsProvider storage={null}>
      <QuickOpen
        files={items}
        multipleRoots
        query={query}
        onOpen={onOpen}
        onLayouts={onLayouts}
        onQuery={onQuery}
        onDismiss={vi.fn()}
      />
    </AppSettingsProvider>
  );
  const { rerender } = render(component(files));
  return {
    input: screen.getByRole("combobox"),
    onOpen,
    onQuery,
    clear: () => rerender(component([])),
  };
}

it("cycles scoped search actions in both directions without taking IME Tab", () => {
  const open = vi.fn(),
    expand = vi.fn(),
    onOpen = vi.fn();
  render(
    <AppSettingsProvider storage={null}>
      <QuickOpen
        scope="资料"
        files={files}
        multipleRoots
        onExpand={expand}
        onOpen={onOpen}
        onLayouts={open}
        query="笔记"
        onQuery={vi.fn()}
        onDismiss={vi.fn()}
      />
    </AppSettingsProvider>,
  );
  const input = screen.getByRole("combobox");
  fireEvent.keyDown(input, { key: "Tab", keyCode: 229 });
  expect(input).toHaveFocus();
  fireEvent.keyDown(input, { key: "Tab" });
  const layouts = screen.getByRole("button", { name: /常用分屏/ });
  expect(layouts).toHaveFocus();
  fireEvent.keyDown(layouts, { key: "Tab" });
  const all = screen.getAllByRole("button").find((b) => b !== layouts)!;
  expect(all).toHaveFocus();
  fireEvent.keyDown(all, { key: "Tab", shiftKey: true });
  expect(layouts).toHaveFocus();
  fireEvent.click(layouts);
  expect(open).toHaveBeenCalledOnce();
  expect(expand).not.toHaveBeenCalled();
  expect(onOpen).not.toHaveBeenCalled();
});
it("keeps layout actions separate from keyboard file matches and composition", () => {
  const open = vi.fn();
  const { input, onOpen } = setup("笔记", open);
  fireEvent.keyDown(input, { key: "Tab", isComposing: true });
  expect(input).toHaveFocus();
  fireEvent.keyDown(input, { key: "Tab" });
  const action = screen.getByRole("button", { name: /常用分屏/ });
  expect(action).toHaveFocus();
  fireEvent.click(action);
  expect(open).toHaveBeenCalledTimes(1);
  expect(onOpen).not.toHaveBeenCalled();
});

it("selects the previous query and keeps Tab in the popup", () => {
  const { input } = setup("已有查询");
  expect((input as HTMLInputElement).selectionStart).toBe(0);
  expect((input as HTMLInputElement).selectionEnd).toBe(4);
  for (const shiftKey of [true, false]) {
    expect(fireEvent.keyDown(input, { key: "Tab", shiftKey })).toBe(false);
    expect(input).toHaveFocus();
  }
});

it("returns focus to the invoker without scrolling when dismissed with Escape", () => {
  render(<button type="button">Open</button>);
  const trigger = screen.getByRole("button");
  trigger.focus();
  const focus = vi.spyOn(trigger, "focus");
  const { input, onOpen } = setup();
  fireEvent.keyDown(input, { key: "Escape", isComposing: true });
  expect(input).toHaveFocus();
  fireEvent.keyDown(input, { key: "Escape" });
  expect(trigger).toHaveFocus();
  expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  expect(onOpen).not.toHaveBeenCalled();
});

it("keeps focus in the query while selecting the right directory and wrapping", () => {
  const { input, onOpen } = setup();
  const selected = () => screen.getByRole("option", { selected: true });
  expect(selected()).toHaveAccessibleName("笔记.md 学习 / 数学");
  fireEvent.keyDown(input, { key: "ArrowUp" });
  expect(selected()).toHaveAccessibleName("笔记.md 学习");
  fireEvent.keyDown(input, { key: "ArrowDown" });
  fireEvent.keyDown(input, { key: "ArrowDown" });
  expect(input).toHaveFocus();
  expect(input).toHaveAttribute("aria-activedescendant", selected().id);
  fireEvent.keyDown(input, { key: "Enter" });
  expect(onOpen).toHaveBeenCalledExactlyOnceWith(files[1]);
  fireEvent.click(screen.getByRole("option", { name: "笔记.md 学习 / 数学" }));
  expect(onOpen).toHaveBeenLastCalledWith(files[0]);
});

it("pages within the popup only, stops at the ends and leaves IME paging alone", () => {
  const { input, onOpen } = setup();
  const list = screen.getByRole("listbox");
  Object.defineProperty(list, "clientHeight", { value: 120 });
  const options = screen.getAllByRole("option");
  for (const row of options) Object.defineProperty(row, "offsetHeight", { value: 40 });
  fireEvent.keyDown(input, { key: "PageDown", isComposing: true });
  fireEvent.keyDown(input, { key: "PageDown", keyCode: 229 });
  expect(options[0]).toHaveAttribute("aria-selected", "true");
  expect(fireEvent.keyDown(input, { key: "PageDown" })).toBe(false);
  expect(options[2]).toHaveAttribute("aria-selected", "true");
  fireEvent.keyDown(input, { key: "PageDown" });
  expect(options[2]).toHaveAttribute("aria-selected", "true");
  fireEvent.keyDown(input, { key: "PageUp" });
  expect(options[0]).toHaveAttribute("aria-selected", "true");
  expect(input).toHaveFocus();
  expect(onOpen).not.toHaveBeenCalled();
});

it("ignores IME and repeated Enter, resets after typing and never opens an empty result", () => {
  const { input, onOpen, onQuery, clear } = setup();
  fireEvent.keyDown(input, { key: "ArrowDown", isComposing: true });
  fireEvent.keyDown(input, { key: "Enter", isComposing: true });
  fireEvent.keyDown(input, { key: "Enter", keyCode: 229 });
  fireEvent.keyDown(input, { key: "Enter", repeat: true });
  expect(screen.getAllByRole("option")[0]).toHaveAttribute("aria-selected", "true");
  fireEvent.keyDown(input, { key: "ArrowDown" });
  fireEvent.change(input, { target: { value: "笔" } });
  expect(onQuery).toHaveBeenCalledWith("笔");
  expect(screen.getAllByRole("option")[0]).toHaveAttribute("aria-selected", "true");
  clear();
  expect(input).not.toHaveAttribute("aria-activedescendant");
  fireEvent.keyDown(input, { key: "ArrowUp" });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(onOpen).not.toHaveBeenCalled();
});

it("distinguishes identical paths in same-name workspaces without path bubbles", () => {
  const items = ["一厂", "二厂"].map((parent) => ({
    workspace: { name: "资料", path: "/项目/" + parent + "/资料" },
    node: { ...files[0]!.node, path: "/项目/" + parent + "/资料/数学/笔记.md" },
  }));
  render(
    <AppSettingsProvider storage={null}>
      <QuickOpen
        files={items}
        multipleRoots
        query=""
        onQuery={vi.fn()}
        onOpen={vi.fn()}
        onDismiss={vi.fn()}
      />
    </AppSettingsProvider>,
  );
  for (const [i, item] of items.entries()) {
    const row = screen.getAllByRole("option")[i]!;
    expect(row).toHaveTextContent((i === 0 ? "一厂" : "二厂") + "/资料 / 数学");
    expect(row).not.toHaveAttribute("title");
    expect(row).toHaveAttribute("aria-description", item.node.path);
  }
});

it("keeps the owning root visible when a query matches only one of two namesakes", () => {
  const workspaces = ["杭州", "离线归档"].map((parent) => ({
    selection: { name: "资料", path: "/" + parent + "/资料" },
  }));
  const match = {
    workspace: workspaces[0]!.selection,
    node: { ...files[0]!.node, path: "/杭州/资料/数学/笔记.md" },
  };
  render(
    <AppSettingsProvider storage={null}>
      <QuickOpen
        files={[match]}
        workspaces={workspaces}
        multipleRoots
        query="数学/笔记"
        onQuery={vi.fn()}
        onOpen={vi.fn()}
        onDismiss={vi.fn()}
      />
    </AppSettingsProvider>,
  );
  expect(screen.getByRole("option")).toHaveTextContent("杭州/资料 / 数学");
});

it("keeps the distinguishing folder and an accessible full name for query matches", () => {
  const items = ["装配", "终检"].map((line) => {
    const relativePath = "服务端/设备管理/历史版本/生产线/" + line + "/追溯/日志.md";
    return {
      ...files[0]!,
      node: {
        ...files[0]!.node,
        name: "日志.md",
        path: "/notes/" + relativePath,
        relativePath,
      },
    };
  });
  const onOpen = vi.fn();
  render(
    <AppSettingsProvider storage={null}>
      <QuickOpen
        files={items}
        multipleRoots
        query="日志.M"
        onQuery={vi.fn()}
        onOpen={onOpen}
        onDismiss={vi.fn()}
      />
    </AppSettingsProvider>,
  );
  const row = screen.getByRole("option", { name: "日志.md 学习 / …/终检/追溯" });
  expect(row.querySelector("mark")).toHaveTextContent("日志.m");
  expect(row).toHaveAttribute("aria-description", items[1]!.node.path);
  fireEvent.click(row);
  expect(onOpen).toHaveBeenCalledWith(items[1]);
});

it("keeps the matched folder and uses the closest root for an open tab", () => {
  const item = {
    tabId: "tab-1",
    workspace: { name: "/project/docs/services/server/src/main/boot", path: "" },
    node: {
      ...files[0]!.node,
      path: "/project/docs/services/server/src/main/boot/笔记.md",
      relativePath: "笔记.md",
    },
  };
  const open = vi.fn();
  render(
    <AppSettingsProvider storage={null}>
      <QuickOpen
        files={[item]}
        multipleRoots
        workspaces={[
          { selection: { name: "项目", path: "/project" } },
          { selection: { name: "文档", path: "/project/docs" } },
        ]}
        query="SERVICES"
        onQuery={vi.fn()}
        onOpen={open}
        onDismiss={vi.fn()}
      />
    </AppSettingsProvider>,
  );
  const option = screen.getByRole("option", {
    name: "笔记.md 已开 · 文档 / services/…/boot",
  });
  expect(option.querySelector("small mark")).toHaveTextContent("services");
  fireEvent.click(option);
  expect(open).toHaveBeenCalledWith(item);
});

it("shortens the path of recent files without hiding a duplicate parent", () => {
  const candidates = ["/notes/A/草稿", "/notes/B/草稿"].map((dir) => ({
    ...files[2]!,
    recent: true,
    workspace: { path: "", name: dir },
    node: { ...files[2]!.node, path: dir + "/笔记.md" },
  }));
  render(
    <AppSettingsProvider storage={null}>
      <QuickOpen
        files={candidates}
        multipleRoots
        query=""
        onQuery={vi.fn()}
        onOpen={vi.fn()}
        onDismiss={vi.fn()}
      />
    </AppSettingsProvider>,
  );
  expect(screen.getByText(/A\/草稿/)).toBeVisible();
  expect(screen.getByText(/B\/草稿/)).toBeVisible();
  expect(screen.queryByText(/\/notes/)).toBeNull();
});
