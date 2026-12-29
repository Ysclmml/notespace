import { useMemo, useState, useRef, useLayoutEffect } from "react";
import { ChoiceMenu } from "../../app/shell/ChoiceMenu";
import { BookmarkIcon, MoreIcon, PlusIcon, SearchIcon } from "../../app/shell/icons";
import { HighlightMatches } from "../workspace-search/SearchHighlight";
import { NoteName } from "../workspace/NoteName";
import { parentCaptions } from "../workspace/quickCandidates";
import { ambiguousNoteNames, noteStem } from "../workspace/workspaceFileName";
import { collectExcerpts, sameMark, type ReadingMark } from "./marks";
import "./MarksPanel.css";

interface Props {
  zh: boolean;
  onNote?: (mark: ReadingMark, note: string) => void;
  destinations?: readonly { id: string; path: string }[];
  onCollect?: (marks: ReadingMark[], id?: string) => boolean;
  onOpenNote?: () => void;
  onAppend?: (mark: ReadingMark, id: string) => boolean;
  marks: readonly ReadingMark[];
  currentPath?: string;
  onCopyText?: (text: string) => void;
  onHighlight?: () => boolean;
  onBookmark?: () => void;
  stale?: ReadingMark;
  onRebind?: (mark: ReadingMark) => void;
  onNavigate: (mark: ReadingMark) => void;
  onToggle: (mark: ReadingMark) => void;
  onCopy: (mark: ReadingMark, withQuote?: boolean) => void;
  onExcerpt: (mark: ReadingMark) => void;
}
export function MarksPanel({
  zh,
  marks,
  currentPath,
  onCopyText,
  onNote,
  destinations,
  onAppend,
  onCollect,
  onOpenNote,
  onBookmark,
  stale,
  onRebind,
  onHighlight,
  onNavigate,
  onCopy,
  onExcerpt,
  onToggle,
}: Props) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "section" | "highlight">("all");
  const [local, setLocal] = useState(
    () => !!currentPath && (!marks.length || marks.some((m) => m.path === currentPath)),
  );
  const [filterOpen, setFilterOpen] = useState(false);
  const [selected, setSelected] = useState<ReadingMark>();
  const [review, setReview] = useState(false);
  const [index, setIndex] = useState(0);
  const [asOf, setAsOf] = useState(Date.now);
  const [days, setDays] = useState(0);
  const needle = query.trim().toLocaleLowerCase();
  const highlight = (text: string) =>
    needle ? (
      <HighlightMatches query={query.trim()} caseSensitive={false} text={text} />
    ) : (
      text
    );
  const results = marks.filter(
    (m) =>
      (!local || !currentPath || m.path === currentPath) &&
      (!needle ||
        [m.title, m.path, m.note, m.selection?.quote].some((s) =>
          s?.toLocaleLowerCase().includes(needle),
        )),
  );
  const count = results.filter((m) => m.selection).length;
  const deck = review
    ? results
        .filter(
          (m) => m.selection && (!days || (m.createdAt ?? 0) >= asOf - days * 86400000),
        )
        .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
    : [];
  const current = Math.min(index, Math.max(0, deck.length - 1));
  const matches = review
    ? deck.slice(current, current + 1)
    : filter === "all"
      ? results
      : results.filter((m) => Boolean(m.selection) === (filter === "highlight"));
  const grouped = new Map<string, ReadingMark[]>();
  for (const mark of matches) {
    const group = grouped.get(mark.path);
    if (group) group.push(mark);
    else grouped.set(mark.path, [mark]);
  }
  const [selection, setSelection] = useState<Set<ReadingMark> | null>(null);
  const highlights = Array.from(grouped.values())
    .flat()
    .filter((mark) => mark.selection);
  const picked = selection ? highlights.filter((mark) => selection.has(mark)) : [];
  const batch = selection && !review && filter !== "section";
  function collect(id?: string) {
    if (picked.length && onCollect?.(picked, id)) setSelection(null);
  }
  const sections = matches.filter((m) => !m.selection);
  const byKind = local && !!currentPath && !review;
  const sectionLabel = zh ? "章节" : "Section";
  const highlightLabel = zh ? "划线" : "Highlight";
  // Derive names from the whole library so filtering never renames a source.
  const sources = useMemo(() => {
    const entries = Array.from(new Set(marks.map((m) => m.path)), (path) => ({
      path,
      name: path.split(/[/\\]/u).at(-1)!,
    }));
    const names = entries.map(({ name }) => name);
    const duplicates = ambiguousNoteNames(names);
    return {
      ambiguous: duplicates,
      parents: parentCaptions(
        entries.filter(({ name }) => duplicates.has(noteStem(name).trim().toLowerCase())),
      ),
    };
  }, [marks]);
  const groups = byKind
    ? [
        { key: "section", label: zh ? "章节" : "Sections", items: sections },
        { key: "highlight", label: zh ? "划线" : "Highlights", items: highlights },
      ].filter((group) => group.items.length)
    : Array.from(grouped, ([path, items]) => ({
        key: path,
        label: (
          <>
            <NoteName name={path.split(/[/\\]/u).at(-1)!} ambiguous={sources.ambiguous} />
            {sources.parents.has(path) && <small>{sources.parents.get(path)}</small>}
          </>
        ),
        items,
      }));
  const showFilters = filterOpen || review || !!batch || !!query || filter !== "all";
  const label = zh ? "筛选书签和划线" : "Filter bookmarks and highlights";
  return (
    <section
      className="reading-marks"
      lang={zh ? "zh-CN" : "en-US"}
      aria-label={zh ? "书签和划线" : "Bookmarks and highlights"}
    >
      <div className="reading-marks__tools">
        <div className="reading-marks__actions">
          {currentPath && (
            <button
              type="button"
              className="reading-marks__scope"
              aria-label={
                zh
                  ? local
                    ? "切换到全部文档"
                    : "切换到当前文档"
                  : local
                    ? "Show all documents"
                    : "Show current document"
              }
              data-hint={
                zh
                  ? local
                    ? "全部文档"
                    : "当前文档"
                  : local
                    ? "All documents"
                    : "Current document"
              }
              onClick={() => {
                setSelection(null);
                setLocal(!local);
                setIndex(0);
              }}
            >
              {local ? (zh ? "当前文档" : "This note") : zh ? "全部文档" : "All notes"}
              <svg
                aria-hidden="true"
                width="14"
                height="14"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="m4 6 3-3 3 3m2 4-3 3-3-3" />
              </svg>
            </button>
          )}
          {onBookmark && (
            <button
              type="button"
              className="reading-marks__add"
              aria-label={zh ? "收藏当前章节" : "Bookmark current section"}
              onClick={() => {
                onBookmark();
                setReview(false);
                setFilter("all");
                setQuery("");
              }}
              data-hint={zh ? "收藏当前章节 · 仅本机" : "Bookmark section locally"}
            >
              <PlusIcon />
            </button>
          )}
          {onHighlight && (
            <button
              className="reading-marks__add reading-marks__highlight"
              type="button"
              title={zh ? "划线并加入书签（仅本机）" : "Highlight and bookmark locally"}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                if (!onHighlight()) return;
                setReview(false);
                setFilter("all");
                setQuery("");
              }}
            >
              <Highlighter />
              <span className="control-caption">{zh ? "划线" : "Highlight"}</span>
            </button>
          )}
          {!!marks.length && (
            <button
              className="reading-marks__add reading-marks__filter-toggle"
              type="button"
              aria-expanded={showFilters}
              data-hint={zh ? "筛选与回顾" : "Filters and review"}
              aria-label={zh ? "筛选与回顾" : "Filters and review"}
              onClick={() => {
                if (showFilters) {
                  setReview(false);
                  setFilter("all");
                  setSelection(null);
                  setQuery("");
                }
                setFilterOpen(!showFilters);
              }}
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 20 20"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                fill="none"
                aria-hidden="true"
              >
                <path d="M2 6h3m4 0h9M2 14h9m4 0h3" />
                <circle cx="7" cy="6" r="2" />
                <circle cx="13" cy="14" r="2" />
              </svg>
            </button>
          )}
        </div>
        {!!marks.length && showFilters && (
          <>
            <div className="search-field">
              <SearchIcon width="16" height="16" />
              <input
                type="search"
                aria-label={label}
                placeholder={zh ? label : "Filter marks"}
                value={query}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                  if (event.key === "Escape" && query) {
                    event.preventDefault();
                    event.stopPropagation();
                    setQuery("");
                    setIndex(0);
                    setSelection(null);
                  }
                  if (event.key === "ArrowDown" && matches.length) {
                    event.preventDefault();
                    event.currentTarget
                      .closest(".reading-marks")
                      ?.querySelector<HTMLButtonElement>(".reading-mark__title")
                      ?.focus();
                  }
                }}
                onChange={(e) => {
                  setSelection(null);
                  setQuery(e.target.value);
                  setIndex(0);
                }}
              />
            </div>
            <div
              className="reading-marks__filters"
              role="group"
              aria-label={zh ? "标记类型" : "Mark type"}
            >
              {(
                [
                  ["all", zh ? "全部" : "All", results.length],
                  ["section", zh ? "章节" : "Sections", results.length - count],
                  ["highlight", zh ? "划线" : "Highlights", count],
                ] as const
              ).map(([key, name, n]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={!review && filter === key}
                  onClick={() => {
                    setReview(false);
                    setSelection(null);
                    setFilter(key);
                  }}
                >
                  {name} <span>{n}</span>
                </button>
              ))}
              <button
                type="button"
                aria-pressed={review}
                onClick={() => {
                  setAsOf(Date.now());
                  setSelection(null);
                  setReview(!review);
                  setIndex(0);
                }}
              >
                {zh ? "回顾" : "Review"}
              </button>
            </div>
            {onCollect &&
              !review &&
              filter !== "section" &&
              (highlights.length > 0 || selection) && (
                <div className="reading-marks__filters reading-marks__batch">
                  <button
                    type="button"
                    aria-pressed={!!batch}
                    aria-label={!zh && !batch ? "Select highlights" : undefined}
                    onClick={() => setSelection(selection ? null : new Set())}
                  >
                    {batch ? (zh ? "取消多选" : "Cancel") : zh ? "多选摘录" : "Select"}
                  </button>
                  {batch && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          setSelection(
                            picked.length === highlights.length
                              ? new Set()
                              : new Set(highlights),
                          )
                        }
                      >
                        {picked.length === highlights.length
                          ? zh
                            ? "清空"
                            : "Clear"
                          : zh
                            ? "全选"
                            : "All"}
                      </button>
                      <span aria-live="polite">
                        {zh ? "已选 " : "Selected "}
                        {picked.length}
                      </span>
                    </>
                  )}
                </div>
              )}
            {review && (
              <>
                <div className="reading-marks__filters reading-marks__dates">
                  {[0, 7, 30].map((n) => (
                    <button
                      key={n}
                      type="button"
                      aria-pressed={days === n}
                      onClick={() => {
                        setIndex(0);
                        setAsOf(Date.now());
                        setDays(n);
                      }}
                    >
                      {n ? n + (zh ? " 天" : " days") : zh ? "全部时间" : "Any time"}
                    </button>
                  ))}
                </div>
                <div className="reading-marks__filters reading-marks__pager">
                  <button
                    type="button"
                    disabled={!current}
                    onClick={() => setIndex(current - 1)}
                  >
                    {zh ? "上一条" : "Previous"}
                  </button>
                  <span>
                    {deck.length ? current + 1 : 0} / {deck.length}
                  </span>
                  <button
                    type="button"
                    disabled={current + 1 >= deck.length}
                    onClick={() => setIndex(current + 1)}
                  >
                    {zh ? "下一条" : "Next"}
                  </button>
                </div>
              </>
            )}
          </>
        )}
      </div>
      {!matches.length && (
        <p role="status">
          {marks.length
            ? zh
              ? "没有匹配项"
              : "No matches"
            : zh
              ? "还没有书签或划线"
              : "No bookmarks or highlights yet"}
        </p>
      )}
      {groups.map((group) => (
        <div className="reading-marks__group" key={group.key}>
          <h3 title={byKind ? undefined : group.key}>
            <span dir="auto">
              {byKind && (group.key === "highlight" ? <Highlighter /> : <BookmarkIcon />)}
              {group.label}
            </span>
            <span aria-hidden={byKind || undefined}>{group.items.length}</span>
          </h3>
          {group.items.map((m) => (
            <div
              className="reading-mark"
              key={JSON.stringify([
                m.path,
                m.anchor,
                m.selection?.from,
                m.selection?.quote,
              ])}
            >
              <button
                className="reading-mark__title"
                type="button"
                title={m.path}
                aria-current={selected && sameMark(selected, m) ? "true" : undefined}
                aria-description={
                  byKind ? undefined : m.selection ? highlightLabel : sectionLabel
                }
                onClick={() => {
                  setSelected(m);
                  onNavigate(m);
                }}
              >
                {!byKind && (m.selection ? <Highlighter /> : <BookmarkIcon />)}
                {m.selection ? (
                  <span className="reading-mark__quote">
                    {highlight(m.selection.quote)}
                  </span>
                ) : (
                  <strong>
                    {highlight(m.title || m.path.split(/[/\\]/u).at(-1) || m.path)}
                  </strong>
                )}
                {m.selection && m.title && !review && (
                  <span aria-hidden="true" className="reading-mark__section">
                    {highlight(m.title)}
                  </span>
                )}
                {m.note && <span className="reading-mark__note">{highlight(m.note)}</span>}
              </button>
              {batch && m.selection && (
                <button
                  type="button"
                  className="reading-mark__pick"
                  aria-pressed={selection.has(m)}
                  aria-label={(zh ? "选择 " : "Select ") + m.selection.quote.slice(0, 40)}
                  onClick={() => {
                    const next = new Set(picked);
                    if (next.has(m)) next.delete(m);
                    else next.add(m);
                    setSelection(next);
                  }}
                >
                  {selection.has(m) ? "✓" : "+"}
                </button>
              )}
              {!batch && (
                <MarkActions
                  zh={zh}
                  stale={m === stale}
                  review={review}
                  title={m.selection?.quote || m.title}
                >
                  {m.selection && (
                    <MarkDetails
                      zh={zh}
                      mark={m}
                      onRemove={review ? () => onToggle(m) : undefined}
                      onNote={onNote}
                      destinations={destinations}
                      onAppend={onAppend}
                    />
                  )}
                  <div className="reading-mark__actions">
                    {review && m.selection ? (
                      <ChoiceMenu
                        label={zh ? "复制" : "Copy"}
                        caption={zh ? "复制" : "Copy"}
                        value=""
                        options={[
                          ...(onCopyText
                            ? [{ value: "text", label: zh ? "复制原文" : "Copy text" }]
                            : []),
                          { value: "quote", label: zh ? "复制摘录" : "Copy quote" },
                          { value: "link", label: zh ? "复制链接" : "Copy link" },
                        ]}
                        onChange={(kind) => {
                          if (kind === "text") onCopyText?.(m.selection!.quote);
                          else onCopy(m, kind === "quote");
                        }}
                      />
                    ) : (
                      <button type="button" onClick={() => onCopy(m)}>
                        {zh ? "复制链接" : "Copy link"}
                      </button>
                    )}
                    {stale === m &&
                      (m.selection ? (
                        <span role="status">{zh ? "原文已变化" : "Text changed"}</span>
                      ) : onRebind ? (
                        <button type="button" onClick={() => onRebind(m)}>
                          {zh ? "绑定到当前章节" : "Bind to current section"}
                        </button>
                      ) : (
                        <span>{zh ? "章节已变化" : "Section changed"}</span>
                      ))}
                    {!review && m.selection && onCopyText && (
                      <button type="button" onClick={() => onCopyText(m.selection!.quote)}>
                        {zh ? "复制原文" : "Copy text"}
                      </button>
                    )}
                    {!review && m.selection && (
                      <button type="button" onClick={() => onCopy(m, true)}>
                        {zh ? "复制摘录" : "Copy quote"}
                      </button>
                    )}
                    {m.selection && (
                      <button type="button" onClick={() => onExcerpt(m)}>
                        {zh ? "摘录" : "Excerpt"}
                      </button>
                    )}
                    {(!review || !m.selection) && (
                      <RemoveMark zh={zh} onRemove={() => onToggle(m)} />
                    )}
                  </div>
                </MarkActions>
              )}
            </div>
          ))}
        </div>
      ))}
      {batch && picked.length > 0 && (
        <div className="reading-marks__filters reading-marks__collection">
          {onCopyText && (
            <button type="button" onClick={() => onCopyText(collectExcerpts(picked))}>
              {zh ? "复制汇总" : "Copy collection"}
            </button>
          )}
          <button type="button" onClick={() => collect()}>
            {zh ? "汇总到新笔记" : "New collection"}
          </button>
          {onOpenNote && (
            <button type="button" onClick={onOpenNote}>
              {zh ? "打开目标笔记…" : "Open target…"}
            </button>
          )}
          {destinations
            ?.filter((d) => !picked.some((mark) => d.path === mark.path))
            .map((d) => (
              <button
                className="reading-marks__target"
                type="button"
                key={d.id}
                title={d.path}
                onClick={() => collect(d.id)}
              >
                {zh ? "追加到 " : "Append to "}
                {d.path.split(/[/\\]/u).slice(-2).join("/")}
              </button>
            ))}
        </div>
      )}
    </section>
  );
}

function MarkActions({
  zh,
  stale,
  review,
  title,
  children,
}: {
  zh: boolean;
  stale: boolean;
  review: boolean;
  title: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {!stale && !review && (
        <button
          className="reading-mark__more"
          type="button"
          aria-label={(zh ? "更多操作 · " : "Actions · ") + title.slice(0, 40)}
          data-hint={zh ? "更多操作" : "Actions"}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <MoreIcon />
        </button>
      )}
      {(stale || review || open) && <div className="reading-mark__details">{children}</div>}
    </>
  );
}

function Highlighter() {
  return (
    <svg
      className="reading-mark__pen"
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth="1.8"
      fill="none"
      strokeLinejoin="round"
    >
      <path d="m7 13 10-10 5 5-10 10zM8 14l-4 4h5l2-2M3 21h15" />
    </svg>
  );
}

function RemoveMark({ zh, onRemove }: { zh: boolean; onRemove: () => void }) {
  const [armed, setArmed] = useState(false);
  return (
    <button
      type="button"
      className="reading-mark__remove"
      data-confirm={armed || undefined}
      onMouseDown={(event) => {
        // WebKit blurs a focused button before the second click, disarming it.
        if (armed && event.button === 0) event.preventDefault();
      }}
      onClick={(e) => {
        if (armed) onRemove();
        else {
          e.currentTarget.focus({ preventScroll: true });
          setArmed(true);
        }
      }}
      onBlur={() => setArmed(false)}
      onKeyDown={(e) => {
        if (e.key === "Escape") setArmed(false);
      }}
    >
      {armed ? (zh ? "确认移除" : "Confirm") : zh ? "移除" : "Remove"}
    </button>
  );
}

function MarkDetails({
  mark,
  zh,
  onNote,
  destinations,
  onAppend,
  onRemove,
}: Pick<Props, "zh" | "onNote" | "destinations" | "onAppend"> & {
  mark: ReadingMark;
  onRemove?: (() => void) | undefined;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const more = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!confirm) return;
    more.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    cancelButton.current?.focus({ preventScroll: true });
  }, [confirm]);
  const cancelRemoval = () => {
    setConfirm(false);
    more.current?.focus({ preventScroll: true });
  };
  if (!onNote && !onRemove) return null;
  return (
    <>
      <div className="reading-mark__actions">
        {onNote && (
          <button
            type="button"
            onClick={() => {
              setDraft(mark.note ?? "");
              setChoosing(false);
              setConfirm(false);
            }}
          >
            {zh ? (mark.note ? "编辑批注" : "添加批注") : "Comment"}
          </button>
        )}
        {onAppend && !onRemove && (
          <button
            type="button"
            aria-expanded={choosing}
            onClick={() => setChoosing(!choosing)}
          >
            {zh ? "追加到…" : "Append to…"}
          </button>
        )}
        {mark.createdAt && <time>{new Date(mark.createdAt).toLocaleDateString()}</time>}
        {onRemove && (
          <ChoiceMenu
            label={zh ? "更多划线操作" : "More highlight actions"}
            className="reading-mark__review-more"
            value=""
            triggerIcon={<MoreIcon />}
            options={[
              ...(onAppend
                ? [{ value: "append", label: zh ? "追加到…" : "Append to…" }]
                : []),
              { value: "remove", label: zh ? "移除" : "Remove" },
            ]}
            onChange={(choice) => {
              setChoosing(choice === "append" && !choosing);
              setConfirm(choice === "remove");
            }}
          />
        )}
      </div>
      {confirm && onRemove && (
        <div
          className="reading-mark__actions"
          onMouseDown={(event) => {
            // WebKit otherwise blurs Cancel before the confirmation click.
            if (event.button === 0) event.preventDefault();
          }}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setConfirm(false);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              cancelRemoval();
            }
          }}
        >
          <button ref={cancelButton} type="button" onClick={cancelRemoval}>
            {zh ? "取消" : "Cancel"}
          </button>
          <button
            className="reading-mark__remove"
            type="button"
            data-confirm="true"
            onClick={onRemove}
          >
            {zh ? "确认移除" : "Confirm removal"}
          </button>
        </div>
      )}
      {draft !== null && onNote && (
        <div>
          <textarea
            rows={3}
            maxLength={500}
            aria-label={zh ? "批注" : "Comment"}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <button
            type="button"
            onClick={() => {
              onNote(mark, draft.trim());
              setDraft(null);
            }}
          >
            {zh ? "保存批注" : "Save comment"}
          </button>
          <button type="button" onClick={() => setDraft(null)}>
            {zh ? "取消" : "Cancel"}
          </button>
        </div>
      )}
      {choosing && (
        <div className="reading-mark__destinations">
          {destinations?.filter((d) => d.path !== mark.path).length ? (
            destinations
              .filter((d) => d.path !== mark.path)
              .map((d) => (
                <button
                  type="button"
                  key={d.id}
                  title={d.path}
                  onClick={() => {
                    if (onAppend?.(mark, d.id)) setChoosing(false);
                  }}
                >
                  {d.path.split(/[/\\]/u).slice(-2).join("/")}
                </button>
              ))
          ) : (
            <span>
              {zh
                ? "请在另一分屏打开可编辑的笔记"
                : "Open an editable note in another pane"}
            </span>
          )}
        </div>
      )}
    </>
  );
}
