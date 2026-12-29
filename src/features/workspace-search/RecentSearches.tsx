import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { rootCaptions } from "./rootCaptions";
import type { WorkspaceSearchRoot } from "./types";
import type { SearchHistoryEntry } from "./searchHistory";

function HistoryGlyph() {
  return (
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
      <circle cx="10" cy="10" r="7.5" />
      <path d="M10 5.8V10l3 2" />
    </svg>
  );
}

// Build captions only while the menu is open. A closed workspace can
// have the same name as an open one, so include historical roots too.
function historyDetails(
  history: readonly SearchHistoryEntry[],
  workspaces: readonly WorkspaceSearchRoot[],
  zh: boolean,
) {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const { query } of history) {
    if (seen.has(query)) repeated.add(query);
    seen.add(query);
  }
  const open = new Set(workspaces.map(({ path }) => path));
  const paths = new Set([...open, ...history.map(({ scopePath }) => scopePath)]);
  paths.delete("");
  const captions = rootCaptions([...paths]);
  return history.map((entry) => {
    const { query, scopePath, caseSensitive, useRegex } = entry;
    const closed = !!scopePath && !open.has(scopePath);
    const scope = captions.get(scopePath) ?? (zh ? "全部工作区" : "All workspaces");
    const mode = [
      caseSensitive ? (zh ? "区分大小写" : "Aa") : "",
      useRegex ? (zh ? "正则" : "Regex") : "",
    ]
      .filter(Boolean)
      .join(" · ");
    return {
      entry,
      expanded: repeated.has(query) || closed,
      mode,
      scope,
      closed,
    };
  });
}

export function RecentSearches({
  zh,
  title,
  clearTitle,
  history,
  workspaces,
  clear,
  describe,
  label,
  apply,
  children,
}: {
  zh: boolean;
  title: string;
  clearTitle: string;
  history: readonly SearchHistoryEntry[];
  workspaces: readonly WorkspaceSearchRoot[];
  clear: () => void;
  describe: (entry: SearchHistoryEntry) => string;
  label: (query: string, context: string) => string;
  apply: (entry: SearchHistoryEntry) => void;
  children?: ReactNode;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const details = open ? historyDetails(history, workspaces, zh) : [];

  function dismiss(restore: boolean) {
    setOpen(false);
    setConfirmClear(false);
    if (restore) trigger.current?.focus({ preventScroll: true });
  }
  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      if (
        event.target instanceof Node &&
        !panel.current?.contains(event.target) &&
        !trigger.current?.contains(event.target)
      )
        dismiss(false);
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside, true);
    };
  }, [open]);

  return (
    <div
      className="workspace-search__recents"
      onKeyDown={(event) => {
        if (
          event.defaultPrevented ||
          event.nativeEvent.isComposing ||
          event.keyCode === 229
        )
          return;
        if (event.key === "Escape" && open) {
          event.stopPropagation();
          event.preventDefault();
          if (confirmClear) setConfirmClear(false);
          else dismiss(true);
          return;
        }
        if (
          !open ||
          !["ArrowDown", "ArrowUp"].includes(event.key) ||
          event.target instanceof HTMLInputElement
        )
          return;
        const buttons = Array.from(
          panel.current?.querySelectorAll<HTMLButtonElement>(
            ".workspace-search__history-list button",
          ) ?? [],
        );
        if (!buttons.length) return;
        event.preventDefault();
        event.stopPropagation();
        const previous = buttons.findIndex((b) => b === event.target);
        const next =
          event.key === "ArrowDown"
            ? (previous + 1) % buttons.length
            : previous <= 0
              ? buttons.length - 1
              : previous - 1;
        const row = buttons[next]!;
        row.focus({ preventScroll: true });
        const list = row.parentElement!;
        if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop;
        else if (row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight)
          list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight;
      }}
    >
      <button
        type="button"
        ref={trigger}
        aria-label={title}
        title={zh ? "最近搜索与收藏" : "Recent and saved searches"}
        aria-description={zh ? "管理收藏搜索" : "Manage saved searches"}
        aria-controls={open ? id : undefined}
        aria-expanded={open}
        onClick={() => {
          if (open) dismiss(true);
          else {
            trigger.current?.focus({ preventScroll: true });
            setOpen(true);
          }
        }}
      >
        <svg
          viewBox="0 0 24 24"
          width="16"
          height="16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M3 4v6h6M3.6 9a9 9 0 1 1 .4 7M12 7v5l3.5 2" />
        </svg>
      </button>
      {open && (
        <section
          id={id}
          ref={panel}
          aria-label={title}
          className="workspace-search__history"
        >
          {children}
          <header>
            <h3>{title}</h3>
            {history.length > 0 && (
              <>
                {confirmClear && (
                  <button type="button" onClick={() => setConfirmClear(false)}>
                    {zh ? "取消" : "Cancel"}
                  </button>
                )}
                <button
                  aria-label={
                    confirmClear ? (zh ? "确认清空" : "Confirm clear") : clearTitle
                  }
                  onClick={() => {
                    if (!confirmClear) {
                      setConfirmClear(true);
                      return;
                    }
                    setConfirmClear(false);
                    clear();
                    dismiss(true);
                  }}
                  type="button"
                >
                  {confirmClear
                    ? zh
                      ? "确认清空"
                      : "Confirm clear"
                    : zh
                      ? "清空"
                      : "Clear"}
                </button>
              </>
            )}
          </header>
          {!history.length && (
            <p className="workspace-search__hint">
              {zh ? "还没有搜索记录" : "No recent searches"}
            </p>
          )}
          <div className="workspace-search__history-list">
            {details.map((detail) => {
              const { entry } = detail;
              const fallback = detail.closed
                ? zh
                  ? "工作区已关闭，将回填全部工作区"
                  : "Workspace closed. Falls back to all workspaces."
                : "";
              const context = [describe(entry), fallback].filter(Boolean).join(" · ");
              return (
                <button
                  className={
                    detail.expanded ? "workspace-search__history-variant" : undefined
                  }
                  aria-label={label(entry.query, context)}
                  key={JSON.stringify([
                    entry.query,
                    entry.scopePath,
                    entry.caseSensitive,
                    entry.useRegex,
                    entry.fileFilter,
                  ])}
                  onClick={() => {
                    dismiss(false);
                    apply(entry);
                  }}
                  title={`${entry.query}\n${context}`}
                  type="button"
                >
                  <HistoryGlyph />
                  <span>
                    <strong>{entry.query}</strong>
                    {detail.expanded ? (
                      <>
                        <small>{detail.mode}</small>
                        <small className="workspace-search__history-scope">
                          {detail.closed && <span>{zh ? "已关闭" : "Closed"}</span>}
                          <span>{detail.scope}</span>
                          {entry.fileFilter && (
                            <span className="workspace-search__history-filter">
                              {entry.fileFilter}
                            </span>
                          )}
                        </small>
                      </>
                    ) : (
                      <small>
                        {[
                          entry.caseSensitive ? "Aa" : "",
                          entry.useRegex ? ".*" : "",
                          entry.fileFilter,
                          entry.scopePath,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </small>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
