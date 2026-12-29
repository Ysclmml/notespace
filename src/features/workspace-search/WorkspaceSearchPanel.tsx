import { parentCaptions } from "../workspace/quickCandidates";
import { rootCaptions } from "./rootCaptions";
import { RecentSearches } from "./RecentSearches";
import { NamedSearches } from "./NamedSearches";
import { useEffect, useMemo, useId, useLayoutEffect, useRef, useState } from "react";
import { ArrowRightIcon, CloseIcon, SearchIcon } from "../../app/shell/icons";
import { normalizeSearchHistoryLimit } from "../../app/settings/searchHistoryLimit";
import { HighlightMatches } from "./SearchHighlight";
import {
  clearSearchHistory,
  loadSearchHistory,
  pushSearchHistory,
  trimSearchHistory,
  type SearchHistoryEntry,
} from "./searchHistory";
import { WorkspaceScopePicker } from "./WorkspaceScopePicker";
import type { WorkspaceAppearance } from "../workspace/workspaceHistory";

import {
  createWorkspaceSearchViewState,
  type WorkspaceSearch,
  type WorkspaceSearchMatch,
  type WorkspaceSearchRoot,
  type WorkspaceSearchViewState,
} from "./types";
import "./WorkspaceSearchPanel.css";

export interface WorkspaceSearchPanelProps {
  readonly locale: "zh-CN" | "en-US";
  readonly workspaces: readonly WorkspaceSearchRoot[];
  readonly appearanceFor?: (path: string) => WorkspaceAppearance;
  readonly search: WorkspaceSearch;
  readonly draftsSearch?: (
    query: string,
    sensitive: boolean,
  ) => ReturnType<WorkspaceSearch>;
  readonly onOpen: (match: WorkspaceSearchMatch) => void;
  readonly onClose: () => void;
  readonly onDock?: () => void;
  readonly onOpenWorkspace?: () => void;
  readonly presentation?: "sidebar" | "dialog";
  readonly historyLimit?: number;
  readonly viewState?: WorkspaceSearchViewState;
  readonly onViewStateChange?: (state: WorkspaceSearchViewState) => void;
}

const messages = {
  "zh-CN": {
    title: "工作区全文搜索",
    context: "上下文",
    input: "搜索文件内容",
    placeholder: "搜索正文",
    caseSensitive: "区分大小写",
    useRegex: "正文正则",
    fileFilter: "文件名或路径筛选（可选正则）",
    fileFilterPlaceholder: "文件名或路径（正则）",
    submit: "搜索",
    searching: "正在搜索…",
    close: "关闭工作区搜索",
    disk: "仅搜索已保存的内容",
    scopeLabel: "搜索范围",
    allRoots: "全部已打开的工作区",
    openWorkspace: "打开工作区…",
    noWorkspace: "先打开一个工作区，即可搜索其中的文档和代码。",
    noMatches: "没有找到匹配内容。",
    error: "无法完成搜索，请重试。",
    invalidSearchPattern: "正文正则表达式无效，请检查后重试。",
    invalidFileFilter: "文件名或路径筛选正则无效，请检查后重试。",
    recentTitle: "最近搜索",
    clearHistory: "清除最近搜索",
    useRecent: (query: string, context: string) => `使用最近搜索：${query}，${context}`,
    historyFilter: (filter: string) => `文件：${filter}`,
    truncated:
      "已达到搜索上限或部分目录无法读取，结果不完整。请缩小范围或使用更具体的文字。",
    unavailable: "以下工作区暂时无法读取：",
    summary: (matches: number, files: number) =>
      `${matches} 个匹配行 · 已搜索 ${files} 个文件`,
    skipped: (count: number) => `因大小、读取限制或内容问题，跳过 ${count} 个文件。`,
  },
  "en-US": {
    title: "Search Workspaces",
    context: "Context",
    input: "Search file contents",
    placeholder: "Search text",
    caseSensitive: "Match case",
    useRegex: "Content regex",
    fileFilter: "File name or path filter (optional regex)",
    fileFilterPlaceholder: "File or path (regex)",
    submit: "Search",
    searching: "Searching…",
    close: "Close workspace search",
    disk: "Searches saved content only",
    scopeLabel: "Search scope",
    allRoots: "All open workspaces",
    openWorkspace: "Open workspace…",
    noWorkspace: "Open a workspace to search its documents and code.",
    noMatches: "No matching contents found.",
    error: "Unable to finish the search. Please try again.",
    invalidSearchPattern:
      "The content regular expression is invalid. Check it and try again.",
    invalidFileFilter: "The file name or path filter is invalid. Check it and try again.",
    recentTitle: "Recent searches",
    clearHistory: "Clear recent searches",
    useRecent: (query: string, context: string) =>
      `Use recent search: ${query}, ${context}`,
    historyFilter: (filter: string) => `Files: ${filter}`,
    truncated:
      "A search limit was reached or some folders could not be read. Results are incomplete. Narrow the scope or search for more specific text.",
    unavailable: "These workspaces could not be read:",
    summary: (matches: number, files: number) =>
      `${matches} matching lines · ${files} files searched`,
    skipped: (count: number) =>
      `${count} files skipped due to size, read limits, or unsupported content.`,
  },
} as const;

function resultKey(match: WorkspaceSearchMatch): string {
  return JSON.stringify([match.rootPath, match.path, match.line, match.column]);
}

function failureKind(
  failure: unknown,
): "invalidSearchPattern" | "invalidFileFilter" | "generic" {
  if (typeof failure !== "object" || failure === null || !("code" in failure))
    return "generic";
  if (failure.code === "invalidSearchPattern") return "invalidSearchPattern";
  if (failure.code === "invalidFileFilter") return "invalidFileFilter";
  return "generic";
}

export function WorkspaceSearchPanel({
  locale,
  workspaces,
  appearanceFor,
  search,
  draftsSearch,
  onOpen,
  onClose,
  onDock,
  onOpenWorkspace,
  presentation = "sidebar",
  historyLimit,
  viewState: controlledViewState,
  onViewStateChange,
}: WorkspaceSearchPanelProps) {
  const labels = messages[locale];
  const zh = locale === "zh-CN";
  const compact = presentation === "sidebar";
  const [filters, setFilters] = useState(false);
  const filterLabel = zh ? "筛选" : "Filters";
  const descriptionId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const mounted = useRef(false);
  const running = useRef(false);
  const effectiveHistoryLimit = normalizeSearchHistoryLimit(historyLimit);
  const [localViewState, setLocalViewState] = useState<WorkspaceSearchViewState>(
    createWorkspaceSearchViewState,
  );
  const controlled = controlledViewState !== undefined && onViewStateChange !== undefined;
  const viewState = controlled ? controlledViewState : localViewState;
  const viewStateRef = useRef(viewState);
  viewStateRef.current = viewState;
  const updateViewState = (
    update:
      | WorkspaceSearchViewState
      | ((current: WorkspaceSearchViewState) => WorkspaceSearchViewState),
  ) => {
    const next = typeof update === "function" ? update(viewStateRef.current) : update;
    viewStateRef.current = next;
    if (controlled) onViewStateChange(next);
    else setLocalViewState(next);
  };
  const {
    query,
    caseSensitive,
    useRegex,
    fileFilter,
    selectedRoot,
    criteriaVersion,
    outcome,
  } = viewState;
  const [history, setHistory] = useState<readonly SearchHistoryEntry[]>(() =>
    loadSearchHistory(undefined, effectiveHistoryLimit),
  );
  // Scrolling 200 results must not re-render the entire shell and editor.
  // Keep position in the list until the dialog closes or an entry is opened.
  const persist = useRef(onViewStateChange);
  useLayoutEffect(() => {
    persist.current = onViewStateChange;
  }, [onViewStateChange]);
  useLayoutEffect(() => {
    const list = resultsRef.current;
    return () => {
      const latest = viewStateRef.current;
      if (list && latest.resultsScrollTop !== list.scrollTop) {
        persist.current?.({ ...latest, resultsScrollTop: list.scrollTop });
      }
    };
  }, []);
  const context = viewState.showContext ?? false;
  const [keyboardKey, setKeyboardKey] = useState<string | null>(null);
  const keyboardMove = useRef(false);
  const [busy, setBusy] = useState(false);
  const drafts = !!draftsSearch && !!viewState.drafts;
  const draftLabel = locale === "zh-CN" ? "未保存的标签" : "Unsaved tabs";
  const scope = workspaces.some((root) => root.path === selectedRoot) ? selectedRoot : "";
  const selectedWorkspaces = scope
    ? workspaces.filter((root) => root.path === scope)
    : workspaces;
  const inputKey = JSON.stringify([
    criteriaVersion,
    query,
    caseSensitive,
    drafts ? null : [useRegex, fileFilter, selectedWorkspaces],
    drafts,
  ]);
  const currentOutcome = outcome?.inputKey === inputKey ? outcome : null;
  const hasFilters = !!(fileFilter || useRegex || scope);
  const captions = useMemo(
    () => rootCaptions(workspaces.map(({ path }) => path)),
    [workspaces],
  );
  const filterSummary = [
    captions.get(scope) ?? scope,
    useRegex ? labels.useRegex : "",
    fileFilter ? (zh ? "路径 " : "Path ") + fileFilter : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const response = currentOutcome?.response;
  const folded = viewState.foldedFiles ?? new Set<string>();
  const pathKey = (m: WorkspaceSearchMatch) => m.rootPath + "\0" + m.path;
  const expanded = response?.matches.filter((m) => !folded.has(pathKey(m)));
  const hasContext = response?.matches.some((m) => m.before != null || m.after != null);
  const keyboardMatch = expanded?.find((m) => resultKey(m) === keyboardKey);
  const openMatch = (match: WorkspaceSearchMatch) => {
    updateViewState((current) => ({
      ...current,
      resultsScrollTop: resultsRef.current?.scrollTop ?? current.resultsScrollTop,
      selectedResultKey: resultKey(match),
    }));
    onOpen(match);
  };
  useLayoutEffect(() => {
    if (!keyboardMove.current) return;
    keyboardMove.current = false;
    const list = resultsRef.current;
    const row = list?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!list || !row) return;
    const bounds = list.getBoundingClientRect(),
      rect = row.getBoundingClientRect();
    if (rect.top < bounds.top + 30) list.scrollTop += rect.top - bounds.top - 30;
    else if (rect.bottom > bounds.bottom) list.scrollTop += rect.bottom - bounds.bottom + 6;
  }, [keyboardKey, context]);
  const { grouped, parents } = useMemo(() => {
    const grouped = new Map<string, WorkspaceSearchMatch[]>();
    for (const match of response?.matches ?? []) {
      const key = `${match.rootPath}\0${match.path}`;
      const group = grouped.get(key) ?? [];
      group.push(match);
      grouped.set(key, group);
    }
    const parents = parentCaptions(
      Array.from(grouped.values(), (rows) => {
        const { relativePath, rootPath } = rows[0]!;
        return {
          name: relativePath.split(/[/\\]/u).at(-1)!,
          path: rootPath + "/" + relativePath,
        };
      }),
    );
    return { grouped, parents };
  }, [response]);

  useEffect(() => {
    mounted.current = true;
    inputRef.current?.focus({ preventScroll: true });
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    setHistory(trimSearchHistory(effectiveHistoryLimit));
  }, [effectiveHistoryLimit]);

  useLayoutEffect(() => {
    if (resultsRef.current) resultsRef.current.scrollTop = viewState.resultsScrollTop;
  }, [currentOutcome?.inputKey, viewState.resultsScrollTop]);

  const replaceCriteria = (
    patch: Partial<
      Pick<
        WorkspaceSearchViewState,
        "query" | "caseSensitive" | "useRegex" | "fileFilter" | "selectedRoot" | "drafts"
      >
    >,
  ) => {
    setKeyboardKey(null);
    updateViewState((current) => ({
      ...current,
      ...patch,
      criteriaVersion: current.criteriaVersion + 1,
      outcome: null,
      foldedFiles: undefined,
      resultsScrollTop: 0,
      selectedResultKey: null,
    }));
  };

  const resetFilters = () => {
    replaceCriteria(
      drafts
        ? { caseSensitive: false }
        : {
            useRegex: false,
            fileFilter: "",
            selectedRoot: "",
            caseSensitive: false,
          },
    );
    inputRef.current?.focus({ preventScroll: true });
  };

  const switchSource = (toDrafts: boolean) => {
    if (toDrafts === drafts) return;
    setKeyboardKey(null);
    setFilters(false);
    const snapshot = viewState.otherSource;
    const same = snapshot?.query === query;
    updateViewState({
      ...viewState,
      drafts: toDrafts,
      caseSensitive: snapshot?.caseSensitive ?? caseSensitive,
      criteriaVersion: same ? snapshot.criteriaVersion : criteriaVersion + 1,
      outcome: same ? snapshot.outcome : null,
      resultsScrollTop: same ? snapshot.resultsScrollTop : 0,
      selectedResultKey: same ? snapshot.selectedResultKey : null,
      foldedFiles: same ? snapshot.foldedFiles : undefined,
      otherSource: {
        query,
        caseSensitive,
        criteriaVersion,
        outcome,
        resultsScrollTop: resultsRef.current?.scrollTop ?? 0,
        selectedResultKey: viewState.selectedResultKey,
        foldedFiles: viewState.foldedFiles,
      },
    });
  };
  const historyContext = (entry: SearchHistoryEntry) =>
    [
      entry.scopePath || labels.allRoots,
      entry.caseSensitive ? labels.caseSensitive : "",
      entry.useRegex ? labels.useRegex : "",
      entry.fileFilter ? labels.historyFilter(entry.fileFilter) : "",
    ]
      .filter(Boolean)
      .join(" · ");

  const applyHistory = (entry: SearchHistoryEntry) => {
    replaceCriteria({
      drafts: false,
      query: entry.query,
      caseSensitive: entry.caseSensitive,
      useRegex: entry.useRegex,
      fileFilter: entry.fileFilter,
      selectedRoot: workspaces.some((workspace) => workspace.path === entry.scopePath)
        ? entry.scopePath
        : "",
    });
    inputRef.current?.focus({ preventScroll: true });
  };

  const submit = async () => {
    if (running.current || !query.trim() || (!drafts && selectedWorkspaces.length === 0))
      return;
    setKeyboardKey(null);
    running.current = true;
    setBusy(true);
    updateViewState((current) => ({
      ...current,
      outcome: null,
      foldedFiles: undefined,
      resultsScrollTop: 0,
      selectedResultKey: null,
    }));
    try {
      const result = drafts
        ? await draftsSearch(query, caseSensitive)
        : await search(selectedWorkspaces, query, caseSensitive, useRegex, fileFilter);
      if (!drafts) {
        const nextHistory = pushSearchHistory(
          {
            query,
            scopePath: scope,
            caseSensitive,
            useRegex,
            fileFilter,
            lastUsedAt: Date.now(),
          },
          undefined,
          effectiveHistoryLimit,
        );
        if (mounted.current) setHistory(nextHistory);
      }
      if (
        mounted.current &&
        viewStateRef.current.criteriaVersion === criteriaVersion &&
        !!viewStateRef.current.drafts === drafts
      )
        updateViewState((current) => ({
          ...current,
          outcome: { inputKey, response: result },
        }));
    } catch (failure) {
      if (
        mounted.current &&
        viewStateRef.current.criteriaVersion === criteriaVersion &&
        !!viewStateRef.current.drafts === drafts
      )
        updateViewState((current) => ({
          ...current,
          outcome: { inputKey, failed: failureKind(failure) },
        }));
    } finally {
      running.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  const savedSearches = (
    <NamedSearches
      zh={locale === "zh-CN"}
      criteria={{ query, scopePath: scope, caseSensitive, useRegex, fileFilter }}
      apply={applyHistory}
      available={(path) => workspaces.some((w) => w.path === path)}
    />
  );
  return (
    <section
      aria-label={labels.title}
      className={`workspace-search workspace-search--${presentation}`}
      onKeyDown={(event) => {
        if (
          event.nativeEvent.isComposing ||
          event.keyCode === 229 ||
          event.defaultPrevented
        )
          return;
        const target = event.target as HTMLElement;
        const row = target.closest<HTMLButtonElement>(".workspace-search__match");
        if (
          (row || target === inputRef.current) &&
          expanded?.length &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.altKey &&
          !event.shiftKey
        ) {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            event.stopPropagation();
            const matches = expanded;
            const selected = row?.dataset.key ?? keyboardKey ?? viewState.selectedResultKey;
            const previous = matches.findIndex((m) => resultKey(m) === selected);
            const direction = event.key === "ArrowDown" ? 1 : -1;
            const i =
              previous < 0
                ? direction > 0
                  ? 0
                  : matches.length - 1
                : (previous + direction + matches.length) % matches.length;
            keyboardMove.current = true;
            setKeyboardKey(resultKey(matches[i]!));
            if (row) inputRef.current?.focus({ preventScroll: true });
            return;
          }
          if (!row && event.key === "Enter" && keyboardMatch) {
            event.preventDefault();
            event.stopPropagation();
            openMatch(keyboardMatch);
            return;
          }
        }
        if (event.key === "Escape" && !event.nativeEvent.isComposing) {
          event.preventDefault();
          event.stopPropagation();
          if (filters) setFilters(false);
          else onClose();
        }
      }}
      role="search"
    >
      <div className="workspace-search__header">
        <h2>{compact ? (zh ? "全文搜索" : "Search") : labels.title}</h2>
        {!drafts && workspaces.length > 0 && (
          <RecentSearches
            zh={zh}
            title={labels.recentTitle}
            clearTitle={labels.clearHistory}
            history={history}
            workspaces={workspaces}
            clear={() => {
              clearSearchHistory();
              setHistory([]);
            }}
            describe={historyContext}
            label={labels.useRecent}
            apply={applyHistory}
          >
            {savedSearches}
          </RecentSearches>
        )}
        {compact && !drafts && (
          <button
            type="button"
            aria-label={filterLabel}
            title={filterLabel}
            aria-pressed={filters}
            data-filtered={hasFilters || undefined}
            onClick={() => setFilters(!filters)}
          >
            <svg
              viewBox="0 0 20 20"
              width="16"
              height="16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M2 6h3m4 0h9M2 14h9m4 0h3" />
              <circle cx="7" cy="6" r="2" />
              <circle cx="13" cy="14" r="2" />
            </svg>
          </button>
        )}
        {onDock && (
          <button
            type="button"
            className="workspace-search__dock"
            disabled={busy}
            onClick={onDock}
            title={compact ? (zh ? "放大" : "Expand") : undefined}
            aria-label={compact ? (zh ? "放大" : "Expand") : undefined}
          >
            {compact ? (
              <svg
                viewBox="0 0 20 20"
                width="16"
                height="16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 3h5v5m0-5-6 6M8 17H3v-5m0 5 6-6" />
              </svg>
            ) : locale === "zh-CN" ? (
              "在侧栏查看"
            ) : (
              "Dock in sidebar"
            )}
          </button>
        )}
        <button aria-label={labels.close} onClick={onClose} type="button">
          <CloseIcon width={16} height={16} />
        </button>
      </div>
      <form
        className="workspace-search__form"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <div className="workspace-search__query">
          <span id={descriptionId} hidden>
            {drafts ? draftLabel : labels.disk}
          </span>
          <div className="search-field">
            <SearchIcon width={16} height={16} />
            <input
              aria-describedby={descriptionId}
              title={drafts ? draftLabel : labels.disk}
              onPointerDown={() => setKeyboardKey(null)}
              aria-label={labels.input}
              autoComplete="off"
              maxLength={512}
              onChange={(event) => replaceCriteria({ query: event.target.value })}
              onKeyDown={(event) => {
                if (event.key === "Enter" && event.nativeEvent.isComposing)
                  event.preventDefault();
              }}
              placeholder={labels.placeholder}
              ref={inputRef}
              spellCheck={false}
              type="search"
              value={query}
            />
            <button
              type="button"
              role="switch"
              className="workspace-search__toggle"
              aria-checked={caseSensitive}
              aria-label={labels.caseSensitive}
              title={labels.caseSensitive}
              onClick={() => replaceCriteria({ caseSensitive: !caseSensitive })}
            >
              Aa
            </button>
          </div>
          <button
            aria-label={busy ? labels.searching : labels.submit}
            title={busy ? labels.searching : labels.submit}
            disabled={busy || !query.trim() || (!drafts && selectedWorkspaces.length === 0)}
            type="submit"
          >
            {presentation === "sidebar" ? (
              busy ? (
                "…"
              ) : (
                <svg
                  viewBox="0 0 20 20"
                  width="17"
                  height="17"
                  aria-hidden="true"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M16 4v8H4m4-4-4 4 4 4" />
                </svg>
              )
            ) : busy ? (
              labels.searching
            ) : (
              labels.submit
            )}
          </button>
        </div>
        <div className="workspace-search__controls">
          {draftsSearch && (
            <div className="workspace-search__mode-toggles">
              <button
                className="workspace-search__toggle"
                type="button"
                aria-pressed={!drafts}
                onClick={() => switchSource(false)}
              >
                {locale === "zh-CN" ? "磁盘文件" : "Saved files"}
              </button>
              <button
                className="workspace-search__toggle"
                type="button"
                aria-pressed={drafts}
                onClick={() => switchSource(true)}
              >
                {draftLabel}
              </button>
            </div>
          )}
          {compact && !drafts && !filters && hasFilters && (
            <div className="workspace-search__applied">
              <button
                type="button"
                aria-description={scope || undefined}
                onClick={() => setFilters(true)}
              >
                {filterSummary}
              </button>
              <button
                type="button"
                disabled={busy}
                aria-label={zh ? "清除已应用的筛选" : "Clear applied filters"}
                title={zh ? "清除已应用的筛选" : "Clear applied filters"}
                onClick={() => {
                  replaceCriteria({ fileFilter: "", selectedRoot: "", useRegex: false });
                  inputRef.current?.focus({ preventScroll: true });
                }}
              >
                <CloseIcon />
              </button>
            </div>
          )}
          {!drafts && (!compact || filters) && (
            <>
              <div className="workspace-search__filters">
                <button
                  type="button"
                  role="switch"
                  className="workspace-search__toggle"
                  aria-checked={useRegex}
                  aria-label={labels.useRegex}
                  title={labels.useRegex}
                  onClick={() => replaceCriteria({ useRegex: !useRegex })}
                >
                  {labels.useRegex}
                </button>

                <button
                  type="button"
                  disabled={!hasFilters && !caseSensitive}
                  onClick={resetFilters}
                >
                  {zh ? "重置筛选" : "Reset filters"}
                </button>
              </div>
              <WorkspaceScopePicker
                appearanceFor={appearanceFor}
                captions={captions}
                allLabel={labels.allRoots}
                disabled={workspaces.length === 0}
                label={labels.scopeLabel}
                onChange={(path) => replaceCriteria({ selectedRoot: path })}
                value={scope}
                workspaces={workspaces}
              />
              <label className="workspace-search__file-filter">
                <input
                  aria-label={labels.fileFilter}
                  title={labels.fileFilter}
                  autoComplete="off"
                  maxLength={256}
                  onChange={(event) =>
                    replaceCriteria({ fileFilter: event.currentTarget.value })
                  }
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && event.nativeEvent.isComposing)
                      event.preventDefault();
                  }}
                  placeholder={labels.fileFilterPlaceholder}
                  spellCheck={false}
                  type="text"
                  value={fileFilter}
                />
              </label>
            </>
          )}
        </div>
      </form>
      <div
        aria-busy={busy}
        data-context={context || undefined}
        className="workspace-search__results"
        ref={resultsRef}
      >
        {!drafts && !workspaces.length ? (
          <div className="workspace-search__empty">
            <p className="workspace-search__hint">{labels.noWorkspace}</p>
            {onOpenWorkspace && (
              <button onClick={onOpenWorkspace} type="button">
                {labels.openWorkspace}
              </button>
            )}
          </div>
        ) : (
          <>
            {drafts && !currentOutcome && !busy && (
              <p className="workspace-search__hint">
                {zh
                  ? "仅搜索未保存的内容，不记录搜索历史。"
                  : "Search unsaved tabs without recording history."}
              </p>
            )}
            {currentOutcome?.failed && (
              <p className="workspace-search__warning" role="alert">
                {currentOutcome.failed === "generic"
                  ? labels.error
                  : labels[currentOutcome.failed]}
              </p>
            )}
            {response && (
              <>
                <div className="workspace-search__summary">
                  <span aria-live="polite">
                    {labels.summary(response.matches.length, response.searchedFiles)}
                  </span>
                  {hasContext && (
                    <button
                      className="workspace-search__toggle"
                      type="button"
                      aria-pressed={context}
                      onClick={() => {
                        updateViewState((current) => ({
                          ...current,
                          showContext: !context,
                        }));
                        keyboardMove.current = true;
                        inputRef.current?.focus({ preventScroll: true });
                      }}
                    >
                      {labels.context}
                    </button>
                  )}
                </div>
                <span
                  className="workspace-search__announcement"
                  aria-live="polite"
                  aria-atomic="true"
                >
                  {keyboardMatch &&
                    [
                      keyboardMatch.relativePath,
                      locale === "zh-CN"
                        ? `第 ${keyboardMatch.line} 行`
                        : `Line ${keyboardMatch.line}`,
                      keyboardMatch.snippet,
                    ].join(" · ")}
                </span>
                {response.truncated && (
                  <p className="workspace-search__warning" role="status">
                    {labels.truncated}
                  </p>
                )}
                {response.skippedFiles > 0 && (
                  <p className="workspace-search__hint">
                    {labels.skipped(response.skippedFiles)}
                  </p>
                )}
                {response.unavailableRoots.length > 0 && (
                  <div className="workspace-search__warning">
                    <p>{labels.unavailable}</p>
                    <ul>
                      {response.unavailableRoots.map((path) => (
                        <li key={path}>{path}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {!response.matches.length &&
                  !response.truncated &&
                  !response.unavailableRoots.length && (
                    <div className="workspace-search__hint">
                      <span>{labels.noMatches}</span>
                      {(caseSensitive || (!drafts && hasFilters)) && (
                        <button
                          className="workspace-search__clear"
                          type="button"
                          onClick={resetFilters}
                        >
                          {zh ? "清除筛选条件" : "Clear filters"}
                        </button>
                      )}
                    </div>
                  )}
                {[...grouped.entries()].map(([key, matches], groupIndex) => {
                  const first = matches[0];
                  if (!first) return null;
                  const path = first.relativePath;
                  const split = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1;
                  const parent = path
                    .slice(0, Math.max(0, split - 1))
                    .replaceAll("\\", "/");
                  const suffix = parents.get(first.rootPath + "/" + path);
                  const location = [
                    workspaces.length > 1
                      ? (captions.get(first.rootPath) ?? first.rootPath)
                      : "",
                    parent.length > 20 && suffix && parent.endsWith("/" + suffix)
                      ? "…/" + suffix
                      : parent,
                  ]
                    .filter(Boolean)
                    .join(" / ");
                  return (
                    <div className="workspace-search__file" key={key}>
                      <h3 aria-description={first.path}>
                        {matches.length > 1 && (
                          <button
                            type="button"
                            className="workspace-search__fold"
                            aria-label={
                              (locale === "zh-CN" ? "展开或折叠 " : "Toggle ") +
                              first.relativePath
                            }
                            aria-expanded={!folded.has(key)}
                            onClick={() => {
                              setKeyboardKey(null);
                              updateViewState((prev) => {
                                const next = new Set(prev.foldedFiles);
                                if (next.has(key)) next.delete(key);
                                else next.add(key);
                                return {
                                  ...prev,
                                  foldedFiles: next,
                                  resultsScrollTop:
                                    resultsRef.current?.scrollTop ?? prev.resultsScrollTop,
                                };
                              });
                            }}
                          >
                            {matches.length}
                            <ArrowRightIcon width={14} height={14} />
                          </button>
                        )}
                        <span>
                          <HighlightMatches
                            text={path.slice(split)}
                            query={useRegex ? "" : query}
                            caseSensitive={caseSensitive}
                          />
                        </span>
                      </h3>
                      {location && (
                        <p className="workspace-search__root" dir="auto">
                          <HighlightMatches
                            text={location}
                            query={useRegex ? "" : query}
                            caseSensitive={caseSensitive}
                          />
                        </p>
                      )}
                      <ul>
                        {!folded.has(key) &&
                          matches.map((match, index) => (
                            <li key={resultKey(match)}>
                              <span
                                hidden
                                id={`${descriptionId}-${groupIndex}-${index}`}
                              >{`${match.relativePath}:${match.line}:${match.column}`}</span>
                              <button
                                aria-current={
                                  (keyboardKey ?? viewState.selectedResultKey) ===
                                  resultKey(match)
                                    ? "true"
                                    : undefined
                                }
                                className="workspace-search__match"
                                data-key={resultKey(match)}
                                onClick={() => {
                                  setKeyboardKey(null);
                                  openMatch(match);
                                }}
                                aria-describedby={`${descriptionId}-${groupIndex}-${index}`}
                                type="button"
                              >
                                {match.heading &&
                                  match.heading !== match.snippet &&
                                  matches[index - 1]?.heading !== match.heading &&
                                  match.snippet.replace(/^#{1,6}\s+/u, "") !==
                                    match.heading && (
                                    <span className="workspace-search__chapter">
                                      {match.heading}
                                    </span>
                                  )}
                                {context && match.before != null && (
                                  <>
                                    <span className="workspace-search__context">
                                      {match.before[0]}
                                    </span>
                                    <span className="workspace-search__context">
                                      {match.before[1]}
                                    </span>
                                  </>
                                )}
                                <span className="workspace-search__line">{match.line}</span>
                                <code>
                                  <HighlightMatches
                                    text={match.snippet}
                                    query={query}
                                    caseSensitive={caseSensitive}
                                    regexMatchRange={
                                      useRegex
                                        ? [match.snippetMatchStart, match.snippetMatchEnd]
                                        : undefined
                                    }
                                  />
                                </code>
                                {context && match.after != null && (
                                  <>
                                    <span className="workspace-search__context">
                                      {match.after[0]}
                                    </span>
                                    <span className="workspace-search__context">
                                      {match.after[1]}
                                    </span>
                                  </>
                                )}
                              </button>
                            </li>
                          ))}
                      </ul>
                    </div>
                  );
                })}
              </>
            )}
          </>
        )}
      </div>
    </section>
  );
}
