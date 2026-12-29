import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  WorkspaceSearchPanel,
  type WorkspaceSearchPanelProps,
} from "./WorkspaceSearchPanel";
import type { WorkspaceSearchResponse } from "./types";
import { loadSearchHistory, SEARCH_HISTORY_STORAGE_KEY } from "./searchHistory";

const match = {
  path: "/example/notes/guide.md",
  relativePath: "notes/guide.md",
  rootPath: "/example",
  line: 23,
  column: 4,
  matchLength: 8,
  snippet: "A matching paragraph",
  snippetMatchStart: 2,
  snippetMatchEnd: 10,
};

const result: WorkspaceSearchResponse = {
  matches: [match],
  searchedFiles: 3,
  skippedFiles: 0,
  unavailableRoots: [],
  truncated: false,
};

function mount(overrides: Partial<WorkspaceSearchPanelProps> = {}) {
  const props: WorkspaceSearchPanelProps = {
    locale: "en-US",
    workspaces: [{ path: "/example", showHidden: false }],
    search: vi.fn().mockResolvedValue(result),
    onOpen: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  };
  return { ...render(<WorkspaceSearchPanel {...props} />), props };
}

function enterQuery(query = "matching") {
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: query } });
}

async function submit() {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
  });
}

beforeEach(() => localStorage.removeItem(SEARCH_HISTORY_STORAGE_KEY));
afterEach(() => localStorage.removeItem(SEARCH_HISTORY_STORAGE_KEY));

describe("WorkspaceSearchPanel", () => {
  it("keeps distinguishing folders on deep duplicate matches without a path tooltip", async () => {
    const matches = ["一厂", "二厂"].map((plant) => {
      const relativePath = "version/archive/production/" + plant + "/工单/guide.md";
      return { ...match, relativePath, path: "/example/" + relativePath };
    });
    const { container } = mount({
      search: vi.fn().mockResolvedValue({ ...result, matches }),
    });
    enterQuery();
    await submit();
    expect(
      [...container.querySelectorAll(".workspace-search__root")].map(
        (el) => el.textContent,
      ),
    ).toEqual(["…/一厂/工单", "…/二厂/工单"]);
    expect(container.querySelector(".workspace-search__file [title]")).toBeNull();
    expect(
      screen.getByRole("button", { description: matches[1]!.relativePath + ":23:4" }),
    ).toBeVisible();
  });
  it("keeps folded result groups across panel and dialog mounts without a second scan", async () => {
    const search = vi
      .fn()
      .mockResolvedValue({ ...result, matches: [match, { ...match, line: 24 }] });
    const save = vi.fn();
    const first = mount({ search, onViewStateChange: save });
    enterQuery();
    await submit();
    const toggle = screen.getByRole("button", { name: "Toggle notes/guide.md" });
    fireEvent.click(toggle);
    first.container.querySelector(".workspace-search__results")!.scrollTop = 37;
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    first.unmount();
    mount({ search, viewState: save.mock.calls.at(-1)![0], onViewStateChange: save });
    expect(screen.getByRole("button", { name: "Toggle notes/guide.md" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(search).toHaveBeenCalledTimes(1);
  });
  it("shows a chapter once for consecutive hits and keeps every location accessible", async () => {
    const matches = ["# matching", "matching one", "matching two", "matching three"].map(
      (snippet, i) => ({
        ...match,
        line: i + 1,
        snippet,
        heading: i < 2 ? "matching" : "Details",
      }),
    );
    const { container } = mount({
      search: vi.fn().mockResolvedValue({ ...result, matches }),
    });
    enterQuery();
    await submit();
    expect(container.querySelectorAll(".workspace-search__chapter")).toHaveLength(1);
    expect(screen.getByText("Details")).toBeVisible();
    expect(container.querySelectorAll(".workspace-search__match")).toHaveLength(4);
  });

  it("highlights matching snippets and file names without changing literal contents or navigation", async () => {
    const literalMatch = {
      ...match,
      relativePath: "matching.md",
      snippet: "<matching> 中文 MATCHING",
    };
    const { container, props } = mount({
      search: vi.fn().mockResolvedValue({ ...result, matches: [literalMatch] }),
    });
    enterQuery();
    await submit();
    expect(
      [...container.querySelectorAll("mark")].map((element) => element.textContent),
    ).toEqual(["matching", "matching", "MATCHING"]);
    expect(container.querySelector("matching")).toBeNull();
    const button = screen.getByRole("button", { description: "matching.md:23:4" });
    expect(button).toHaveTextContent("<matching> 中文 MATCHING");
    fireEvent.click(button);
    expect(props.onOpen).toHaveBeenCalledExactlyOnceWith(literalMatch);
  });
  it("searches only after explicit submission and opens a result without closing the panel", async () => {
    const { props } = mount();
    expect(screen.getByRole("searchbox")).toHaveFocus();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("searchbox")).toHaveAccessibleDescription(
      "Searches saved content only",
    );
    expect(screen.queryByText(/press Enter/)).toBeNull();
    enterQuery();
    expect(props.search).not.toHaveBeenCalled();
    await submit();
    expect(props.search).toHaveBeenCalledExactlyOnceWith(
      props.workspaces,
      "matching",
      false,
      false,
      "",
    );
    expect(screen.getByText("1 matching lines · 3 files searched")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "23 A matching paragraph" }));
    expect(props.onOpen).toHaveBeenCalledExactlyOnceWith(match);
    expect(props.onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("search")).toBeVisible();
  });

  it("supports matching case and explicitly refreshes disk results", async () => {
    const { props } = mount();
    enterQuery("MATCH");
    fireEvent.click(screen.getByRole("switch", { name: "Match case" }));
    await submit();
    expect(props.search).toHaveBeenCalledWith(props.workspaces, "MATCH", true, false, "");
    await submit();
    expect(props.search).toHaveBeenCalledTimes(2);
  });

  it("keeps absolute paths off the visible menu while distinguishing same-name roots", () => {
    const paths = ["/projects/杭州/技术资料", "/other/归档/技术资料"];
    const { props } = mount({
      workspaces: paths.map((path) => ({ path, showHidden: false })),
    });
    fireEvent.click(screen.getByRole("button", { name: "Filters" }));
    const scope = screen.getByRole("combobox", { name: "Search scope" });
    fireEvent.click(scope);
    const option = screen.getByRole("option", { name: paths[1] });
    expect(option).toHaveTextContent(/^归档\/技术资料$/);
    expect(option).not.toHaveAttribute("title");
    expect(screen.getByRole("listbox")).not.toHaveTextContent("/projects/");
    fireEvent.click(option);
    expect(scope).toHaveTextContent(/^归档\/技术资料$/);
    expect(scope).toHaveAttribute("aria-description", paths[1]);
    expect(props.search).not.toHaveBeenCalled();
  });

  it("does not search empty input or no-workspace scope", () => {
    const { props } = mount({ workspaces: [] });
    expect(screen.getByRole("button", { name: "Search" })).toBeDisabled();
    enterQuery();
    expect(screen.getByRole("button", { name: "Search" })).toBeDisabled();
    expect(screen.getByText(/Open a workspace/)).toBeVisible();
    expect(props.search).not.toHaveBeenCalled();
  });

  it("keeps requests serial and hides a late result for an edited query", async () => {
    let resolve!: (result: WorkspaceSearchResponse) => void;
    const { props } = mount({
      search: vi.fn(
        () =>
          new Promise<WorkspaceSearchResponse>((done) => {
            resolve = done;
          }),
      ),
    });
    enterQuery("first");
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(screen.getByRole("button", { name: "Searching…" })).toBeDisabled();
    enterQuery("second");
    expect(props.search).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolve(result);
    });
    expect(screen.queryByText("A matching paragraph")).not.toBeInTheDocument();
    enterQuery("first");
    expect(screen.queryByText("A matching paragraph")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Search" })).toBeEnabled();
  });

  it("does not expose results after root or hidden-file settings change", async () => {
    const { props, rerender } = mount();
    enterQuery();
    await submit();
    expect(
      screen.getByRole("button", { description: "notes/guide.md:23:4" }),
    ).toHaveTextContent("A matching paragraph");
    rerender(
      <WorkspaceSearchPanel
        {...props}
        workspaces={[{ path: "/example", showHidden: true }]}
      />,
    );
    expect(
      screen.queryByRole("button", { description: "notes/guide.md:23:4" }),
    ).not.toBeInTheDocument();
    expect(props.search).toHaveBeenCalledTimes(1);
  });

  it("clearly reports bounds, skipped files and unreadable roots without claiming no matches", async () => {
    mount({
      search: vi.fn().mockResolvedValue({
        ...result,
        matches: [],
        truncated: true,
        skippedFiles: 2,
        unavailableRoots: ["/example/offline"],
      }),
    });
    enterQuery();
    await submit();
    expect(screen.getByText(/Results are incomplete/)).toBeVisible();
    expect(screen.getByText(/2 files skipped/)).toBeVisible();
    expect(screen.getByText("/example/offline")).toBeVisible();
    expect(screen.queryByText("No matching contents found.")).not.toBeInTheDocument();
  });

  it("passes regex and file-filter controls separately and highlights the native match length", async () => {
    const regexMatch = {
      ...match,
      snippet: "before item-2048 after",
      column: 8,
      matchLength: 9,
      snippetMatchStart: 7,
      snippetMatchEnd: 16,
    };
    const { container, props } = mount({
      search: vi.fn().mockResolvedValue({ ...result, matches: [regexMatch] }),
    });
    enterQuery("item-\\d+");
    fireEvent.click(screen.getByRole("button", { name: "Filters" }));
    fireEvent.click(screen.getByRole("switch", { name: "Content regex" }));
    fireEvent.click(screen.getByRole("switch", { name: "Match case" }));
    fireEvent.change(screen.getByRole("textbox", { name: /File name or path filter/ }), {
      target: { value: "\\.(md|tsx)$" },
    });
    await submit();
    expect(props.search).toHaveBeenCalledExactlyOnceWith(
      props.workspaces,
      "item-\\d+",
      true,
      true,
      "\\.(md|tsx)$",
    );
    expect(container.querySelector("mark")).toHaveTextContent("item-2048");
    expect(
      screen.getByRole("button", { description: "notes/guide.md:23:8" }),
    ).toHaveTextContent("before item-2048 after");
  });

  it("restores a successful search with its context on the next mount and can clear history", async () => {
    const roots = [
      { path: "/example", showHidden: false },
      { path: "/code", showHidden: true },
    ];
    const first = mount({ workspaces: roots });
    enterQuery("TODO|FIXME");
    fireEvent.click(screen.getByRole("button", { name: "Filters" }));
    fireEvent.click(screen.getByRole("combobox", { name: "Search scope" }));
    fireEvent.click(screen.getByRole("option", { name: "/code" }));
    fireEvent.click(screen.getByRole("switch", { name: "Match case" }));
    fireEvent.click(screen.getByRole("switch", { name: "Content regex" }));
    fireEvent.change(screen.getByRole("textbox", { name: /File name or path filter/ }), {
      target: { value: "\\.(md|tsx)$" },
    });
    await submit();
    expect(loadSearchHistory()).toMatchObject([
      {
        query: "TODO|FIXME",
        scopePath: "/code",
        caseSensitive: true,
        useRegex: true,
        fileFilter: "\\.(md|tsx)$",
      },
    ]);
    first.unmount();

    const second = mount({ workspaces: roots });
    const clock = screen.getByRole("button", { name: "Recent searches" });
    expect(clock).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("region", { name: "Recent searches" })).toBeNull();
    fireEvent.click(clock);
    const recent = screen.getByRole("region", { name: "Recent searches" });
    expect(recent.querySelector("small")).toBeVisible();
    expect(recent).toHaveTextContent("/code");
    expect(recent).not.toHaveTextContent("Content regex");
    fireEvent.click(
      screen.getByRole("button", {
        name: /Use recent search: TODO\|FIXME, \/code.*Match case.*Content regex/,
      }),
    );
    expect(screen.getByRole("searchbox")).toHaveValue("TODO|FIXME");
    fireEvent.click(screen.getByRole("button", { name: "Filters" }));
    expect(screen.getByRole("combobox", { name: "Search scope" })).toHaveTextContent(
      /^code$/,
    );
    expect(screen.getByRole("switch", { name: "Match case" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(screen.getByRole("switch", { name: "Content regex" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(screen.getByRole("textbox", { name: /File name or path filter/ })).toHaveValue(
      "\\.(md|tsx)$",
    );
    expect(second.props.search).not.toHaveBeenCalled();
    expect(screen.getByRole("searchbox")).toHaveFocus();
    expect(recent).not.toBeInTheDocument();
    fireEvent.click(clock);
    fireEvent.click(screen.getByRole("button", { name: "Clear recent searches" }));
    expect(loadSearchHistory()).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Confirm clear" }));
    expect(screen.queryByRole("region", { name: "Recent searches" })).toBeNull();
    expect(localStorage.getItem(SEARCH_HISTORY_STORAGE_KEY)).toBeNull();
    expect(screen.getByRole("searchbox")).toHaveValue("TODO|FIXME");
    expect(recent).not.toBeInTheDocument();
  });

  it("distinguishes repeated queries by root, mode and filter without running a search", () => {
    const base = {
      query: "工单",
      scopePath: "/project/一厂/docs",
      fileFilter: "",
      useRegex: false,
      caseSensitive: false,
    };
    localStorage.setItem(
      SEARCH_HISTORY_STORAGE_KEY,
      JSON.stringify([
        { ...base, lastUsedAt: 5 },
        { ...base, scopePath: "/archive/二厂/docs", lastUsedAt: 4 },
        { ...base, scopePath: "", lastUsedAt: 3 },
        {
          ...base,
          caseSensitive: true,
          useRegex: true,
          fileFilter: "接口.*",
          lastUsedAt: 2,
        },
        { ...base, query: "物料", lastUsedAt: 1 },
      ]),
    );
    const { props } = mount({ workspaces: [{ path: base.scopePath, showHidden: false }] });
    fireEvent.click(screen.getByRole("button", { name: "Recent searches" }));
    const rows = screen.getAllByRole("button", { name: /Use recent search: 工单/ });
    expect(rows).toHaveLength(4);
    expect(rows[0]).toHaveTextContent("一厂/docs");
    expect(rows[1]).toHaveTextContent("二厂/docs");
    expect(rows[1]).toHaveTextContent("Closed");
    expect(rows[2]).toHaveTextContent("All workspaces");
    expect(rows[3]).toHaveTextContent("Aa · Regex");
    expect(rows[3]).toHaveTextContent("接口.*");
    expect(screen.getByRole("button", { name: /Use recent search: 物料/ })).not.toHaveClass(
      "workspace-search__history-variant",
    );
    fireEvent.click(rows[3]!);
    expect(screen.getByRole("searchbox")).toHaveValue("工单");
    fireEvent.click(screen.getByRole("button", { name: "Filters" }));
    expect(screen.getByRole("switch", { name: "Content regex" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(screen.getByRole("textbox", { name: /File name or path filter/ })).toHaveValue(
      "接口.*",
    );
    expect(props.search).not.toHaveBeenCalled();
    expect(loadSearchHistory()).toHaveLength(5);
  });

  it("falls back to all open roots when a saved scope is no longer open", () => {
    localStorage.setItem(
      SEARCH_HISTORY_STORAGE_KEY,
      JSON.stringify([
        {
          query: "old workspace",
          scopePath: "/closed",
          caseSensitive: false,
          useRegex: false,
          fileFilter: "",
          lastUsedAt: 1,
        },
      ]),
    );
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Recent searches" }));
    fireEvent.click(
      screen.getByRole("button", { name: /Use recent search: old workspace/ }),
    );
    expect(screen.getByRole("searchbox")).toHaveValue("old workspace");
    fireEvent.click(screen.getByRole("button", { name: "Filters" }));
    expect(screen.getByRole("combobox", { name: "Search scope" })).toHaveTextContent(
      "All open workspaces (1)",
    );
  });

  it("shows specific regex errors, clears stale errors on edits, and keeps generic failures retryable", async () => {
    const search = vi
      .fn()
      .mockRejectedValueOnce({ code: "invalidSearchPattern" })
      .mockRejectedValueOnce({ code: "invalidFileFilter" })
      .mockRejectedValueOnce(new Error("native failure"))
      .mockResolvedValueOnce({ ...result, matches: [] });
    mount({ search });
    enterQuery("(");
    fireEvent.click(screen.getByRole("button", { name: "Filters" }));
    fireEvent.click(screen.getByRole("switch", { name: "Content regex" }));
    await submit();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "content regular expression is invalid",
    );
    expect(loadSearchHistory()).toEqual([]);
    enterQuery("matching");
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.change(screen.getByRole("textbox", { name: /File name or path filter/ }), {
      target: { value: "[" },
    });
    await submit();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "file name or path filter is invalid",
    );
    fireEvent.change(screen.getByRole("textbox", { name: /File name or path filter/ }), {
      target: { value: "" },
    });
    await submit();
    expect(screen.getByRole("alert")).toHaveTextContent("Unable to finish the search");
    await submit();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText("No matching contents found.")).toBeVisible();
  });

  it("clears restrictive filters from an empty result without losing the query or running a scan", async () => {
    const search = vi.fn().mockResolvedValue({ ...result, matches: [] });
    mount({ search });
    enterQuery("工位");
    fireEvent.click(screen.getByRole("button", { name: "Filters" }));
    fireEvent.change(screen.getByRole("textbox", { name: /File name or path filter/ }), {
      target: { value: "xyz" },
    });
    await submit();
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.getByRole("searchbox")).toHaveFocus();
    expect(screen.getByRole("searchbox")).toHaveValue("工位");
    expect(screen.getByRole("textbox", { name: /File name or path filter/ })).toHaveValue(
      "",
    );
    expect(search).toHaveBeenCalledTimes(1);
  });

  it("shows the distinguishing parent after closing the scope picker for identically named roots", () => {
    mount({
      workspaces: ["/dev/mes/docs", "/ops/mes/docs"].map((path) => ({
        path,
        showHidden: false,
      })),
    });
    fireEvent.click(screen.getByRole("button", { name: "Filters" }));
    fireEvent.click(screen.getByRole("combobox", { name: "Search scope" }));
    fireEvent.click(screen.getByRole("option", { name: "/dev/mes/docs" }));
    fireEvent.click(screen.getByRole("button", { name: "Filters" }));
    expect(screen.getByRole("button", { name: "dev/mes/docs" })).toBeVisible();
  });

  it("keeps applied filters visible when closed and clears them without scanning", () => {
    const { props } = mount({ locale: "zh-CN" });
    fireEvent.click(screen.getByRole("button", { name: "筛选" }));
    fireEvent.change(screen.getByRole("textbox", { name: /文件名或路径筛选/ }), {
      target: { value: "工位.*" },
    });
    fireEvent.click(screen.getByRole("switch", { name: "正文正则" }));
    fireEvent.click(screen.getByRole("button", { name: "筛选" }));
    expect(screen.getByText("正文正则 · 路径 工位.*")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "清除已应用的筛选" }));
    expect(screen.queryByText(/路径 工位/)).toBeNull();
    expect(props.search).not.toHaveBeenCalled();
    expect(screen.getByRole("searchbox")).toHaveFocus();
  });

  it("renders Chinese labels and closes on Escape while preserving IME input", async () => {
    const { props } = mount({ locale: "zh-CN" });
    expect(screen.getByRole("search", { name: "工作区全文搜索" })).toBeVisible();
    expect(screen.getByRole("switch", { name: "区分大小写" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "筛选" }));
    expect(screen.getByRole("switch", { name: "正文正则" })).toBeVisible();
    expect(screen.getByRole("textbox", { name: /文件名或路径筛选/ })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "筛选" }));
    enterQuery("中文");
    fireEvent.keyDown(screen.getByRole("searchbox"), { key: "Escape", isComposing: true });
    expect(props.onClose).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "搜索" }));
    });
    expect(props.search).toHaveBeenCalledWith(props.workspaces, "中文", false, false, "");
    fireEvent.keyDown(screen.getByRole("searchbox"), { key: "Escape" });
    expect(props.onClose).toHaveBeenCalledOnce();
  });

  it("discards a request that finishes after the panel unmounts", async () => {
    let resolve!: (result: WorkspaceSearchResponse) => void;
    const { props, unmount } = mount({
      search: vi.fn(
        () =>
          new Promise<WorkspaceSearchResponse>((done) => {
            resolve = done;
          }),
      ),
    });
    enterQuery();
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    unmount();
    await act(async () => {
      resolve(result);
    });
    expect(props.onOpen).not.toHaveBeenCalled();
    expect(screen.queryByRole("search")).not.toBeInTheDocument();
  });
});

it("searches dirty tabs without a workspace, a disk request or a history write", async () => {
  const draftsSearch = vi.fn().mockResolvedValue(result);
  const { props } = mount({ workspaces: [], draftsSearch });
  fireEvent.click(screen.getByText("Unsaved tabs"));
  enterQuery();
  await submit();
  expect(draftsSearch).toHaveBeenCalledWith("matching", false);
  expect(props.search).not.toHaveBeenCalled();
  expect(loadSearchHistory()).toHaveLength(0);
  expect(screen.getByText("guide.md")).toBeVisible();
  expect(screen.getByText("notes")).toBeVisible();
});
it("restores a named scope only on request, without rescanning", () => {
  const { props } = mount();
  enterQuery("namesake");
  const history = screen.getByRole("button", { name: "Recent searches" });
  expect(screen.queryByText("Save search")).toBeNull();
  fireEvent.click(history);
  fireEvent.click(screen.getByText("Save search"));
  expect(screen.getByPlaceholderText("Search name")).toHaveFocus();
  fireEvent.keyDown(screen.getByPlaceholderText("Search name"), { key: "Escape" });
  expect(screen.getByText("Save search")).toHaveFocus();
  fireEvent.click(screen.getByText("Save search"));
  fireEvent.change(screen.getByPlaceholderText("Search name"), {
    target: { value: "常用" },
  });
  fireEvent.click(screen.getByText("Save"));
  expect(screen.getByText("Save search")).toHaveFocus();
  fireEvent.click(history);
  enterQuery("other");
  expect(screen.queryByText("常用")).toBeNull();
  fireEvent.click(history);
  fireEvent.click(screen.getByText("常用"));
  expect(screen.getByRole("searchbox")).toHaveValue("namesake");
  expect(props.search).not.toHaveBeenCalled();
  expect(history).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(history);
  fireEvent.click(screen.getByLabelText("Remove 常用"));
});

it("keeps sidebar options, paths and recent searches directly accessible after submitting", async () => {
  const { props } = mount({ onDock: vi.fn() });
  enterQuery();
  fireEvent.click(screen.getByRole("button", { name: "Filters" }));
  const regex = screen.getByRole("switch", { name: "Content regex" });
  const path = screen.getByRole("textbox", { name: /File name or path filter/ });
  fireEvent.click(regex);
  fireEvent.change(path, { target: { value: "notes" } });
  expect(props.search).not.toHaveBeenCalled();
  await submit();
  expect(regex).toHaveAttribute("aria-checked", "true");
  expect(path).toHaveValue("notes");
  const library = screen.getByRole("button", { name: "Recent searches" });
  fireEvent.click(library);
  expect(screen.getByRole("button", { name: /Use recent search: matching/ })).toBeVisible();
  fireEvent.click(library);
  expect(screen.getByText("guide.md")).toBeVisible();
  expect(screen.getByText("notes")).toBeVisible();
  expect(props.search).toHaveBeenCalledTimes(1);
});
it("opens history only on request and leaves the results and editor alone on dismiss", async () => {
  const { props } = mount({ draftsSearch: vi.fn() });
  expect(screen.queryByText("Type a term and press Return to search.")).toBeNull();
  const clock = screen.getByRole("button", { name: "Recent searches" });
  fireEvent.click(clock);
  expect(screen.getByText("No recent searches")).toBeVisible();
  fireEvent.pointerDown(screen.getByRole("searchbox"));
  expect(clock).toHaveAttribute("aria-expanded", "false");
  enterQuery();
  await submit();
  const hit = screen.getByRole("button", { description: "notes/guide.md:23:4" });
  const results = hit.closest(".workspace-search__results")!;
  results.scrollTop = 52;
  fireEvent.click(clock);
  expect(hit).toBeVisible();
  fireEvent.keyDown(clock, { key: "ArrowDown" });
  const row = screen.getByRole("button", { name: /Use recent search: matching/ });
  expect(row).toHaveFocus();
  fireEvent.keyDown(row, { key: "ArrowUp" });
  expect(row).toHaveFocus();
  fireEvent.keyDown(row, { key: "Escape", keyCode: 229 });
  expect(row).toBeVisible();
  fireEvent.keyDown(row, { key: "Escape", isComposing: true });
  expect(row).toBeVisible();
  fireEvent.keyDown(row, { key: "Escape" });
  expect(clock).toHaveFocus();
  expect(props.onClose).not.toHaveBeenCalled();
  expect(results.scrollTop).toBe(52);
  fireEvent.click(clock);
  fireEvent.click(screen.getByRole("button", { name: "Clear recent searches" }));
  fireEvent.pointerDown(hit);
  fireEvent.click(clock);
  expect(screen.queryByText("Confirm clear")).toBeNull();
  expect(loadSearchHistory()).toHaveLength(1);
  fireEvent.click(screen.getByText("Unsaved tabs"));
  expect(screen.queryByRole("region", { name: "Recent searches" })).toBeNull();
  expect(props.search).toHaveBeenCalledTimes(1);
});

it("keeps disk filters and result selection across sources without a new scan", async () => {
  const { props } = mount({ draftsSearch: vi.fn().mockResolvedValue(result) });
  enterQuery();
  fireEvent.click(screen.getByRole("button", { name: "Filters" }));
  fireEvent.change(screen.getByRole("textbox", { name: /File name or path filter/ }), {
    target: { value: "guide" },
  });
  await submit();
  fireEvent.click(screen.getByRole("button", { description: "notes/guide.md:23:4" }));
  fireEvent.click(screen.getByText("Unsaved tabs"));
  expect(screen.queryByRole("button", { description: "notes/guide.md:23:4" })).toBeNull();
  fireEvent.click(screen.getByText("Saved files"));
  expect(
    screen.getByRole("button", { description: "notes/guide.md:23:4" }),
  ).toHaveAttribute("aria-current", "true");
  expect(props.search).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Filters" }));
  expect(screen.getByRole("textbox", { name: /File name or path filter/ })).toHaveValue(
    "guide",
  );
  fireEvent.click(screen.getByText("Reset filters"));
  expect(screen.getByRole("searchbox")).toHaveValue("matching");
  expect(screen.queryByRole("button", { description: "notes/guide.md:23:4" })).toBeNull();
});
