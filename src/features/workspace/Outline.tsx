import "./Outline.css";
import { HighlightMatches } from "../workspace-search/SearchHighlight";
import { BookmarkIcon, SearchIcon } from "../../app/shell/icons";
import { sectionMarks, type ReadingMark } from "../reading-marks/marks";
import {
  memo,
  useCallback,
  useMemo,
  useState,
  useRef,
  useLayoutEffect,
  useEffect,
  type ReactNode,
  type RefObject,
} from "react";
import { followOutline } from "./outlineFollow";
import { WorkspaceContextMenu } from "./WorkspaceTree";
import {
  adjacentSection,
  applySectionMove,
  planSectionMove,
  type MoveError,
  type SectionMove,
} from "./sectionMove";
import {
  projectOutline,
  markdownSection,
  outlineTree,
  type OutlineItem,
} from "./outlineModel";

const ROW_HEIGHT = 30;
const PAGE_SIZE = 32;

// Reserve the full scroll range, but mount controls only near the viewport.
// Keep neighbours of the focused page too: native Tab and Shift+Tab must
// still reach the next row after a manual scroll away from keyboard focus.
const PAGE_HEIGHT = ROW_HEIGHT * PAGE_SIZE;
const OutlinePage = memo(function OutlinePage({
  page,
  renderRow,
}: {
  page: number[];
  renderRow: (index: number) => ReactNode;
}) {
  // Mount each page in one operation. In WebKit, attaching individual rows
  // to the live sidebar can cost a millisecond each beside a long note.
  return <div role="presentation">{page.map(renderRow)}</div>;
});

function OutlinePages({
  pages,
  list,
  renderRow,
}: {
  pages: number[][];
  list: RefObject<HTMLDivElement | null>;
  renderRow: (index: number) => ReactNode;
}) {
  const [range, setRange] = useState({ start: -1, end: 1 });
  const [focused, setFocused] = useState(-2);
  const windowed = pages.length > 3;
  // The parent attaches the scroll container ref after child layout effects.
  useEffect(() => {
    const box = list.current;
    if (!box || !windowed) return;
    const update = () => {
      const top = box.scrollTop;
      const start = Math.floor(top / PAGE_HEIGHT) - 1;
      const end = Math.floor((top + box.clientHeight) / PAGE_HEIGHT) + 1;
      setRange((prev) =>
        prev.start === start && prev.end === end ? prev : { start, end },
      );
    };
    update();
    const resize =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    resize?.observe(box);
    box.addEventListener("scroll", update, { passive: true });
    return () => {
      resize?.disconnect();
      box.removeEventListener("scroll", update);
    };
  }, [list, pages, windowed]);
  return pages.map((page, i) => (
    <div
      key={page[0]}
      role="presentation"
      className="outline__page"
      style={{ height: page.length * ROW_HEIGHT }}
      onFocus={() => setFocused(i)}
      onBlur={(event) => {
        const next = event.relatedTarget;
        if (!(next instanceof Node) || !event.currentTarget.contains(next)) setFocused(-2);
      }}
    >
      {(!windowed ||
        (i >= range.start && i <= range.end) ||
        Math.abs(focused - i) <= 1) && <OutlinePage page={page} renderRow={renderRow} />}
    </div>
  ));
}

export interface OutlineView {
  editorKey: number;
  query: string;
  folded: ReadonlySet<number>;
  top: number;
  current: number;
}
interface OutlineProps {
  readonly maxDepth?: number;
  readonly onMoveFailed?: (reason: MoveError) => void;
  readonly views?: Map<string, OutlineView>;
  readonly tabId?: string;
  readonly editorKey?: number;
  readonly path?: string;
  readonly marked?: readonly ReadingMark[];
  readonly onMark?: (mark: ReadingMark) => void;
  readonly onCopyLink?: (mark: ReadingMark) => void;
  readonly host?: RefObject<HTMLElement | null>;
  readonly mode?: "visual" | "source";
  readonly locale?: "zh-CN" | "en-US";
  readonly markdown: string;
  readonly onCopySection?: (section: string) => void;
  readonly copyLabel?: string;
  readonly onNavigate?: (item: OutlineItem, index: number) => void;
  readonly label?: string;
  readonly emptyLabel?: string;
  readonly lineLabel?: (line: number) => string;
}

// A prose edit moves every subsequent character offset, but it usually
// leaves the visible outline unchanged. Resolve actions against the latest
// committed source without rebuilding hundreds of rows during composition.
export const Outline = memo(function Outline({
  markdown,
  onNavigate,
  onCopySection,
  onMoveFailed,
  host,
  mode,
  ...props
}: OutlineProps) {
  // Keep the previous projection per mounted document. React discards the
  // stale render before rendering any rows, even for interrupted updates.
  const [projection, setProjection] = useState(() => projectOutline(markdown));
  if (projection.markdown !== markdown) setProjection(projectOutline(markdown, projection));
  const items = projection.rows;
  const paintRef = useRef<(index: number) => void>(() => {});
  const latest = useRef({ projection, onNavigate, onCopySection });
  useLayoutEffect(() => {
    latest.current = { projection, onNavigate, onCopySection };
  }, [projection, onNavigate, onCopySection]);
  useEffect(() => {
    if (!host?.current || !items.length) return;
    return followOutline(host.current, items, (i) => paintRef.current(i));
  }, [items, host, mode]);
  const navigate = useCallback((index: number) => {
    const state = latest.current;
    const item = state.projection.resolve()[index];
    if (item) state.onNavigate?.(item, index);
  }, []);
  const copy = useCallback((index: number) => {
    const state = latest.current;
    state.onCopySection?.(
      markdownSection(state.projection.markdown, state.projection.resolve(), index),
    );
  }, []);
  const move = useCallback(
    (index: number, target: number, below: boolean) => {
      if (!host?.current || !mode || !onMoveFailed) return;
      const plan = planSectionMove(
        latest.current.projection.markdown,
        index,
        target,
        below,
      );
      if (typeof plan === "string") onMoveFailed(plan);
      else if (applySectionMove(host.current, mode, plan)) return plan;
      else onMoveFailed("editor");
    },
    [host, mode, onMoveFailed],
  );
  return (
    <OutlineRows
      {...props}
      move={onMoveFailed && host && mode ? move : undefined}
      items={items}
      paintRef={paintRef}
      navigate={navigate}
      copy={onCopySection ? copy : undefined}
    />
  );
});

type RowsProps = Omit<
  OutlineProps,
  "markdown" | "onNavigate" | "onCopySection" | "host" | "mode"
> & {
  paintRef: RefObject<(index: number) => void>;
  items: readonly OutlineItem[];
  navigate: (index: number) => void;
  move?: (index: number, target: number, below: boolean) => SectionMove | undefined;
  copy?: (index: number) => void;
};

const OutlineRows = memo(
  function OutlineRows({
    items,
    views,
    tabId,
    editorKey,
    path,
    marked,
    onMark,
    onCopyLink,
    paintRef,
    maxDepth = 4,
    locale = "zh-CN",
    navigate,
    move,
    copy,
    copyLabel = "复制本节 Markdown",
    label = "文档大纲",
    emptyLabel = "当前文档没有标题",
    lineLabel = (line) => `第 ${line} 行`,
  }: RowsProps) {
    const sections = useMemo(() => (path ? sectionMarks(path, items) : []), [path, items]);
    const saved = useMemo(
      () => new Set(marked?.filter((m) => !m.selection).map((m) => m.anchor)),
      [marked],
    );
    const [savedView] = useState(() => {
      const saved = tabId ? views?.get(tabId) : undefined;
      return saved?.editorKey === editorKey ? saved : undefined;
    });
    const [query, setQuery] = useState(savedView?.query ?? "");
    const [menu, setMenu] = useState<{
      index: number;
      x: number;
      y: number;
      keyboard: boolean;
      trigger: HTMLElement;
      items: readonly OutlineItem[];
    }>();
    const [folded, setFolded] = useState<Set<number>>(() => new Set(savedView?.folded));
    const restored = useRef(savedView?.current);
    const list = useRef<HTMLDivElement>(null);
    const zh = locale === "zh-CN";
    const { parents, branches, visible, directMatches } = useMemo(
      () => outlineTree(items, query, folded, maxDepth),
      [items, query, folded, maxDepth],
    );
    // Page boundaries are based on the filtered, expanded outline.
    const { pages, positions } = useMemo(() => {
      const ids = Array.from(visible);
      const result: number[][] = [];
      for (let i = 0; i < ids.length; i += PAGE_SIZE)
        result.push(ids.slice(i, i + PAGE_SIZE));
      return { pages: result, positions: new Map(ids.map((id, i) => [id, i])) };
    }, [visible]);
    const current = useRef(-1);
    useLayoutEffect(() => {
      if (list.current && savedView) list.current.scrollTop = savedView.top;
    }, [savedView]);
    useLayoutEffect(() => {
      if (!views || !tabId || editorKey === undefined) return;
      const box = list.current;
      return () => {
        views.set(tabId, {
          editorKey,
          query,
          folded,
          top: box?.scrollTop ?? 0,
          current: current.current,
        });
      };
    }, [views, tabId, editorKey, query, folded]);
    const hiddenNotice = useRef<HTMLButtonElement>(null);
    const rows = useRef(new Map<number, HTMLButtonElement>());
    const highlighted = useRef(-1);
    useLayoutEffect(() => {
      const box = list.current;
      if (!box) return;
      const buttons = rows.current;
      let last: number | undefined;
      paintRef.current = (index) => {
        const keepScroll =
          restored.current !== undefined && (index < 0 || index === restored.current);
        if (index >= 0) restored.current = undefined;
        current.current = index;
        if (hiddenNotice.current) {
          const title =
            query.trim() && !visible.has(index) ? items[index]?.title : undefined;
          hiddenNotice.current.hidden = !title;
          if (title)
            hiddenNotice.current.textContent = zh
              ? "当前在「" + title + "」· 显示当前"
              : "Now in “" + title + "” · Reveal";
        }
        while (index >= 0 && !visible.has(index)) index = parents[index] ?? -1;
        if (index === last) return;
        const position = positions.get(index);
        if (
          !keepScroll &&
          position !== undefined &&
          !query.trim() &&
          !box.contains(document.activeElement)
        ) {
          const height = box.clientHeight;
          const top = position * ROW_HEIGHT;
          if (top < box.scrollTop || top + ROW_HEIGHT > box.scrollTop + height)
            box.scrollTop = Math.max(0, top - height / 3);
        }
        buttons.get(highlighted.current)?.removeAttribute("aria-current");
        highlighted.current = last = index;
        buttons.get(index)?.setAttribute("aria-current", "location");
      };
      paintRef.current(current.current);
    }, [visible, positions, parents, query, items, zh, paintRef]);
    const focusRow = (position: number, parent?: number) => {
      const id = pages[Math.floor(position / PAGE_SIZE)]?.[position % PAGE_SIZE];
      if (parent !== undefined && (id === undefined || parents[id] !== parent)) return;
      const box = list.current;
      if (id === undefined || !box) return;
      const y = position * ROW_HEIGHT;
      if (y < box.scrollTop) box.scrollTop = y;
      else if (y + ROW_HEIGHT > box.scrollTop + box.clientHeight)
        box.scrollTop = y + ROW_HEIGHT - box.clientHeight;
      const control = rows.current.get(id);
      if (control) control.focus({ preventScroll: true });
      else {
        // A distant Home/End target mounts on the next scroll event.
        const active = document.activeElement;
        pendingFocus.current = { id, active };
        box.dispatchEvent(new Event("scroll"));
      }
    };
    const pendingFocus = useRef<{ id: number; active: Element | null } | null>(null);
    const dragging = useRef<
      { index: number; items: readonly OutlineItem[]; target?: HTMLElement } | undefined
    >(undefined);
    const resetDrag = () => {
      if (dragging.current?.target) delete dragging.current.target.dataset.drop;
      dragging.current = undefined;
    };
    const reorder = (index: number, target: number, below: boolean) => {
      const plan = move?.(index, target, below);
      if (!plan) {
        rows.current.get(index)?.focus({ preventScroll: true });
        return;
      }
      setFolded((prev) => new Set([...prev].map(plan.mapIndex)));
    };
    const menuActions =
      menu && menu.items === items && !query.trim() && move
        ? ([-1, 1] as const).flatMap((step) => {
            const adjacent = adjacentSection(items, menu.index, step);
            if (!adjacent) return [];
            const count = (step === 1 ? adjacent.second : adjacent.end) - menu.index - 1;
            const label =
              step === 1 ? (zh ? "下移本节" : "Move down") : zh ? "上移本节" : "Move up";
            return [
              {
                label:
                  label +
                  (count ? (zh ? "（含 " + count + " 个子节）" : " (+" + count + ")") : ""),
                action: () => {
                  reorder(
                    menu.index,
                    step === 1 ? adjacent.second : adjacent.first,
                    step === 1,
                  );
                },
              },
            ];
          })
        : [];
    const section = menu && menu.items === items ? sections[menu.index] : undefined;
    const copyActions =
      menu && menu.items === items
        ? [
            ...(section?.anchor && onCopyLink
              ? [
                  {
                    label: zh ? "复制章节链接" : "Copy section link",
                    action: () => onCopyLink(section),
                  },
                ]
              : []),
            ...(copy ? [{ label: copyLabel, action: () => copy(menu.index) }] : []),
          ]
        : [];
    const openMenu = (
      index: number,
      trigger: HTMLElement,
      keyboard: boolean,
      x?: number,
      y?: number,
    ) => {
      const bounds = trigger.getBoundingClientRect();
      setMenu({
        index,
        trigger,
        keyboard,
        items,
        x: x ?? bounds.left,
        y: y ?? bounds.bottom,
      });
    };
    if (items.length === 0) {
      return <p className="outline-empty">{emptyLabel}</p>;
    }

    return (
      <nav
        data-filtering={!!query.trim() || undefined}
        className="outline"
        aria-label={label}
      >
        <div className="outline__tools">
          <div className="search-field">
            <SearchIcon width="16" height="16" />
            <input
              type="search"
              aria-label={zh ? "搜索标题" : "Search headings"}
              placeholder={zh ? "搜索标题" : "Search"}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === "ArrowDown" && visible.size) {
                  e.preventDefault();
                  e.stopPropagation();
                  const first = directMatches.values().next().value;
                  focusRow(first === undefined ? 0 : (positions.get(first) ?? 0));
                }
                if (e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  setQuery("");
                }
                if (e.key === "Enter") {
                  const index = directMatches.values().next().value;
                  if (index === undefined) return;
                  // WebKit delivers the default insertParagraph to the newly focused editor.
                  e.preventDefault();
                  e.stopPropagation();
                  if (!e.repeat) navigate(index);
                }
              }}
            />
            {query.trim() && (
              <span
                className="outline__count"
                role="status"
                aria-label={zh ? "匹配标题数" : "Matching headings"}
              >
                {directMatches.size}
              </span>
            )}
          </div>
        </div>
        <button
          ref={hiddenNotice}
          type="button"
          className="outline__notice"
          hidden
          onClick={() => {
            setQuery("");
            setFolded((prev) => {
              const next = new Set(prev);
              for (let i = parents[current.current] ?? -1; i >= 0; i = parents[i] ?? -1)
                next.delete(i);
              return next;
            });
          }}
        />
        <div className="outline__list" ref={list} role="list">
          {!visible.size && (
            <p className="outline-empty">
              {!query.trim() && items.length
                ? zh
                  ? `没有 H${maxDepth} 及以上标题，可在外观中调整`
                  : `No headings through H${maxDepth}. Adjust in Appearance.`
                : zh
                  ? "没有匹配的标题"
                  : "No matching headings"}
            </p>
          )}
          <OutlinePages
            pages={pages}
            list={list}
            renderRow={(index) => {
              const item = items[index]!;
              const more = !!(copy || (onCopyLink && sections[index]?.anchor));
              const expanded = menu?.items === items && menu.index === index;
              return (
                <div
                  className="outline__row"
                  data-level={item.level}
                  role="listitem"
                  aria-posinset={positions.get(index)! + 1}
                  aria-setsize={visible.size}
                  key={index}
                  style={{ paddingInlineStart: (item.level - 1) * 12 }}
                >
                  {branches.has(index) ? (
                    <button
                      className="outline__fold"
                      type="button"
                      aria-expanded={!!query.trim() || !folded.has(index)}
                      aria-label={
                        (folded.has(index) && !query.trim()
                          ? zh
                            ? "展开"
                            : "Expand"
                          : zh
                            ? "折叠"
                            : "Collapse") +
                        " · " +
                        item.title
                      }
                      disabled={!!query.trim()}
                      onClick={() =>
                        setFolded((prev) => {
                          const next = new Set(prev);
                          if (next.has(index)) next.delete(index);
                          else next.add(index);
                          return next;
                        })
                      }
                    >
                      <svg
                        width="12"
                        height="12"
                        viewBox="0 0 16 16"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.7"
                        aria-hidden="true"
                      >
                        <path d="m6 3 5 5-5 5" />
                      </svg>
                    </button>
                  ) : (
                    <span className="outline__spacer" />
                  )}
                  <button
                    ref={(el) => {
                      if (el) {
                        rows.current.set(index, el);
                        if (pendingFocus.current?.id === index) {
                          const { active } = pendingFocus.current;
                          pendingFocus.current = null;
                          if (document.activeElement === active)
                            el.focus({ preventScroll: true });
                        }
                        if (highlighted.current === index)
                          el.setAttribute("aria-current", "location");
                      } else rows.current.delete(index);
                    }}
                    className="outline__item"
                    data-match={directMatches.has(index) || undefined}
                    draggable={!!move && !query.trim()}
                    onDragStart={(event) => {
                      if (!move || query.trim()) return event.preventDefault();
                      event.dataTransfer.effectAllowed = "move";
                      event.dataTransfer.setData(
                        "application/x-notespace-section",
                        String(index),
                      );
                      dragging.current = { items, index };
                    }}
                    onDragEnd={resetDrag}
                    onDragOver={(event) => {
                      const drag = dragging.current;
                      if (!drag) return;
                      if (drag.target) delete drag.target.dataset.drop;
                      if (
                        !move ||
                        query.trim() ||
                        drag.items !== items ||
                        drag.index === index ||
                        items[drag.index]?.level !== item.level
                      )
                        return;
                      event.preventDefault();
                      event.dataTransfer.dropEffect = "move";
                      const el = event.currentTarget,
                        rect = el.getBoundingClientRect();
                      el.dataset.drop =
                        event.clientY >= rect.top + rect.height / 2 ? "after" : "before";
                      drag.target = el;
                    }}
                    onDragLeave={(event) => {
                      delete event.currentTarget.dataset.drop;
                    }}
                    onDrop={(event) => {
                      const drag = dragging.current;
                      if (!drag) return;
                      event.preventDefault();
                      const side = event.currentTarget.dataset.drop;
                      resetDrag();
                      if (!side || drag.items !== items || query.trim() || !move) return;
                      reorder(drag.index, index, side === "after");
                    }}
                    onContextMenu={(event) => {
                      if (
                        !more &&
                        (!move ||
                          query.trim() ||
                          (!adjacentSection(items, index, -1) &&
                            !adjacentSection(items, index, 1)))
                      )
                        return;
                      event.preventDefault();
                      event.stopPropagation();
                      const keyboard = !event.clientX && !event.clientY;
                      openMenu(
                        index,
                        event.currentTarget,
                        keyboard,
                        keyboard ? undefined : event.clientX,
                        keyboard ? undefined : event.clientY,
                      );
                    }}
                    onClick={() => navigate(index)}
                    onKeyDown={(event) => {
                      if (
                        event.altKey ||
                        event.ctrlKey ||
                        event.metaKey ||
                        event.shiftKey ||
                        event.nativeEvent.isComposing ||
                        event.keyCode === 229
                      )
                        return;
                      const pos = positions.get(index)!;
                      switch (event.key) {
                        case "Home":
                          focusRow(0);
                          break;
                        case "End":
                          focusRow(visible.size - 1);
                          break;
                        case "ArrowDown":
                          focusRow(pos + 1);
                          break;
                        case "ArrowUp":
                          focusRow(pos - 1);
                          break;
                        case "ArrowRight":
                          if (branches.has(index)) {
                            if (!query.trim() && folded.has(index))
                              setFolded((prev) => {
                                const next = new Set(prev);
                                next.delete(index);
                                return next;
                              });
                            else focusRow(pos + 1, index);
                          }
                          break;
                        case "ArrowLeft":
                          if (!query.trim() && branches.has(index) && !folded.has(index))
                            setFolded((prev) => new Set(prev).add(index));
                          else focusRow(positions.get(parents[index] ?? -1) ?? -1);
                          break;
                        case "Enter":
                          if (!event.repeat) navigate(index);
                          break;
                        default:
                          return;
                      }
                      event.preventDefault();
                      event.stopPropagation();
                    }}
                    aria-label={item.title}
                    title={item.title + " · " + lineLabel(item.line)}
                    type="button"
                  >
                    {directMatches.has(index) ? (
                      <HighlightMatches
                        text={item.title}
                        query={query.trim()}
                        caseSensitive={false}
                      />
                    ) : (
                      item.title
                    )}
                  </button>
                  {sections[index]?.anchor && onMark && (
                    <button
                      type="button"
                      className="outline__copy outline__bookmark"
                      aria-pressed={saved.has(sections[index]!.anchor)}
                      aria-label={
                        (zh ? "章节书签" : "Bookmark section") + " · " + item.title
                      }
                      title={zh ? "章节书签" : "Bookmark section"}
                      onClick={() => onMark(sections[index]!)}
                    >
                      <BookmarkIcon width="16" height="16" />
                    </button>
                  )}
                  {more && (
                    <button
                      type="button"
                      className="outline__copy outline__more"
                      aria-haspopup="menu"
                      aria-expanded={expanded}
                      title={zh ? "章节操作" : "Section actions"}
                      aria-label={
                        (zh ? "章节操作" : "Section actions") + " · " + item.title
                      }
                      onClick={(event) =>
                        openMenu(index, event.currentTarget, event.detail === 0)
                      }
                    >
                      <svg
                        aria-hidden="true"
                        width="16"
                        height="16"
                        viewBox="0 0 16 16"
                        fill="currentColor"
                      >
                        <circle cx="3" cy="8" r="1.2" />
                        <circle cx="8" cy="8" r="1.2" />
                        <circle cx="13" cy="8" r="1.2" />
                      </svg>
                    </button>
                  )}
                </div>
              );
            }}
          />
        </div>
        {menu && (menuActions.length > 0 || copyActions.length > 0) && (
          <WorkspaceContextMenu
            label={zh ? "章节操作" : "Section actions"}
            menu={menu}
            groups={[copyActions, menuActions]}
            onClose={() => setMenu(undefined)}
          />
        )}
      </nav>
    );
  },
  (a, b) => {
    const keys = Object.keys(a) as (keyof RowsProps)[];
    return (
      keys.length === Object.keys(b).length &&
      keys.every((k) => k === "items" || a[k] === b[k]) &&
      a.items.length === b.items.length &&
      (a.items === b.items ||
        a.items.every(({ title, level, line }, i) => {
          const next = b.items[i]!;
          return next.title === title && next.level === level && next.line === line;
        }))
    );
  },
);
