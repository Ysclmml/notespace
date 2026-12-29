import type { Node } from "@milkdown/kit/prose/model";
import {
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { CloseIcon } from "../../app/shell/icons";
import { restoreDialogFocus } from "../../app/shell/dialogFocus";
import { ChoiceMenu } from "../../app/shell/ChoiceMenu";
import { tableShortcuts } from "../help/tableShortcuts";
import { isProgressColumn, columnTone, progressValue } from "./tableStatus";
import "./TablePreview.css";

type Sort = { column: number; direction: "ascending" | "descending" };

function revealColumn(header: HTMLTableCellElement, home = false) {
  const pane = header.closest<HTMLElement>(".table-preview__viewport")!;
  const rect = header.getBoundingClientRect();
  const bounds = pane.getBoundingClientRect();
  const right = bounds.left + pane.clientWidth;
  const left =
    bounds.left +
    (pane.hasAttribute("data-pinned") && header.cellIndex
      ? pane.querySelector("th")!.offsetWidth
      : 0);
  if (home) pane.scrollLeft = 0;
  else if (rect.left < left || rect.width > right - left)
    pane.scrollLeft += rect.left - left;
  else if (rect.right > right) pane.scrollLeft += rect.right - right;
}

const numberPattern = /^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?[%％]?$/u;
function columnIcon(kind: "display" | ColumnView) {
  const paths = {
    display:
      "M2 5h2m4 0h6M2 11h6m4 0h2M8 5a2 2 0 1 1-4 0 2 2 0 1 1 4 0M12 11a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
    auto: "M2 6V3h3m6 0h3v3m0 4v3h-3m-6 0H2v-3m4-2h4M8 6v4",
    category: "M2 2h5v5H2zM10 2h4v5h-4zM2 10h5v4H2zM10 10h4v4h-4z",
    bars: "M2 4h8M2 8h12M2 12h5",
    text: "M3 5V3h10v2M8 3v10m-3 0h6",
  };
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.45"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[kind]} />
    </svg>
  );
}

function numberOf(value: string) {
  return numberPattern.test(value) ? Number(value.replace(/[,％%]/gu, "")) : undefined;
}

function formattedLabel(cell: Node, label: string) {
  const p = cell.firstChild;
  if (
    !p ||
    cell.childCount !== 1 ||
    !p.content.content.some((n) => n.marks.length) ||
    !p.content.content.every((n) => n.isText || n.type.name === "hardbreak")
  )
    return label;
  return p.content.content.map((part, index) => {
    if (!part.isText) return <br key={index} />;
    const marks = part.marks.map((mark) => mark.type.name);
    return (
      <span key={index} data-format={marks.join(" ")}>
        {part.text}
      </span>
    );
  });
}

function readCell(cell: Node) {
  const label = cell
    .textBetween(0, cell.content.size, " ", (n) =>
      n.type.name === "hardbreak"
        ? "\n"
        : String(n.attrs.alt || n.attrs.value || n.attrs.title || n.attrs.src || ""),
    )
    .trim();
  const part = cell.firstChild;
  const plain =
    part?.childCount === 1 && part.firstChild?.isText && !part.firstChild.marks.length;
  const align = cell.attrs.alignment;
  const textAlign: CSSProperties["textAlign"] =
    align === "right" || align === "center" ? align : undefined;
  return {
    label,
    rendered: formattedLabel(cell, label),
    plain: plain && cell.childCount === 1 ? label : "",
    textAlign,
    number: numberOf(label),
  };
}

type ColumnView = "auto" | "category" | "bars" | "text";
type Cell = ReturnType<typeof readCell>;
const swatches = ["iris", "sea", "clay", "berry", "sky", "leaf"] as const;

function previewColumn(title: string, cells: (Cell | undefined)[]) {
  const categories = new Map<string, string>();
  let max = 0;
  let percentage: boolean | undefined;
  let numeric = true;
  for (const cell of cells) {
    if (!cell?.label) continue;
    if (cell.plain && cell.plain.length <= 24 && !categories.has(cell.plain))
      categories.set(cell.plain, swatches[categories.size % swatches.length]!);
    const pct = /[%％]$/u.test(cell.plain);
    percentage ??= pct;
    if (
      !cell.plain ||
      cell.number === undefined ||
      !Number.isFinite(cell.number) ||
      cell.number < 0 ||
      pct !== percentage ||
      (pct && cell.number > 100)
    ) {
      numeric = false;
    } else max = Math.max(max, cell.number);
  }
  const tone = columnTone(title);
  const progress = isProgressColumn(title);
  const bars = numeric && max > 0;
  return {
    bars,
    category: categories.size > 0,
    paint(cell: Cell, mode: ColumnView = "auto") {
      if (mode === "text" || !cell.plain) return {};
      if (mode === "category") return { tone: categories.get(cell.plain) };
      if (mode === "bars" && bars && cell.number !== undefined)
        return { progress: (percentage ? cell.number : (cell.number / max) * 100) + "%" };
      return {
        tone: tone?.(cell.plain),
        progress: progress ? progressValue(cell.plain) : undefined,
      };
    },
  };
}

export function TablePreview({
  table,
  zh,
  onClose,
}: {
  table: Node;
  zh: boolean;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const activeHeader = useRef<HTMLTableCellElement | null>(null);
  const zoomAnchor = useRef<{
    column?: HTMLTableCellElement;
    row?: HTMLTableRowElement | null;
    offset: number;
  } | null>(null);
  const [overflow, setOverflow] = useState(false);
  const [lastJump, setLastJump] = useState("");
  const [zoom, setZoom] = useState(100);
  const [canPin, setCanPin] = useState(false);
  const [pin, setPin] = useState(true);
  const pinned = canPin && pin;
  const [sort, setSort] = useState<Sort>();
  const [modes, setModes] = useState<Partial<Record<number, ColumnView>>>({});
  const { columns, rows } = useMemo(() => {
    const [columns = { id: 0, cells: [] }, ...rows] = table.content.content.map(
      (row, id) => ({ id, cells: row.content.content.map(readCell) }),
    );
    return { columns, rows };
  }, [table]);
  // Derive categories before sorting so each label keeps the same color.
  const display = useMemo(
    () =>
      columns.cells.map(({ plain }, i) =>
        previewColumn(
          plain,
          rows.map((row) => row.cells[i]),
        ),
      ),
    [columns, rows],
  );
  const title = zh ? "表格预览" : "Table preview";
  const reset = zh ? "原始顺序" : "Original order";
  const sorted = useMemo(() => {
    if (!sort) return rows;
    const collator = new Intl.Collator(zh ? "zh-CN" : "en", {
      numeric: true,
      sensitivity: "base",
    });
    const { column, direction } = sort;
    return rows.slice().sort((a, b) => {
      const x = a.cells[column],
        y = b.cells[column];
      if (!x?.label || !y?.label) return Number(!!y?.label) - Number(!!x?.label);
      let diff: number;
      if (x.number !== undefined && y.number !== undefined) diff = x.number - y.number;
      else if (x.number === undefined && y.number === undefined)
        diff = collator.compare(x.label, y.label);
      else diff = x.number !== undefined ? -1 : 1;
      return direction === "ascending" ? diff : -diff;
    });
  }, [rows, sort, zh]);
  useLayoutEffect(() => {
    const el = dialog.current!;
    const previous = document.activeElement;
    if (el.showModal) el.showModal();
    else el.open = true;
    el.focus({ preventScroll: true });
    return () => restoreDialogFocus(previous, { close: () => el.close?.() });
  }, []);
  useLayoutEffect(() => {
    const pane = viewport.current!;
    const table = pane.querySelector("table")!;
    const first = table.querySelector("th");
    if (!first) return;
    const measure = () => {
      const width = pane.clientWidth;
      // Keep at least half of the pane available for the moving columns.
      const wider = pane.scrollWidth > width + 1;
      setOverflow(wider);
      setCanPin(wider && first.offsetWidth <= width / 2);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(pane);
    observer.observe(table);
    observer.observe(first);
    return () => observer.disconnect();
  }, [table]);
  // Only zooming the preview needs an anchor. Read one visible row, even
  // when the table has thousands of rows. Never scroll the outer document.
  function changeZoom(next: number) {
    if (next === zoom) return;
    const pane = viewport.current!;
    const first = pane.querySelector("th");
    if (!first) return;
    const bounds = pane.getBoundingClientRect();
    const firstRect = first.getBoundingClientRect();
    const top = firstRect.bottom;
    const row =
      pane.scrollTop > 0
        ? (document
            .elementFromPoint?.(bounds.left + 12, top + 1)
            ?.closest("tbody tr") as HTMLTableRowElement | null)
        : null;
    const rect = row && pane.contains(row) ? row.getBoundingClientRect() : null;
    const header = activeHeader.current;
    const left = pinned ? firstRect.right : bounds.left;
    const cell = header?.getBoundingClientRect();
    // A manual scroll away from the chosen column takes precedence.
    const column =
      header && cell && cell.right > left && cell.left < bounds.left + pane.clientWidth
        ? header
        : undefined;
    zoomAnchor.current = {
      column,
      row: rect ? row : null,
      offset: rect?.height ? (top - rect.top) / rect.height : 0,
    };
    setZoom(next);
  }
  useLayoutEffect(() => {
    const anchor = zoomAnchor.current;
    if (!anchor) return;
    const pane = viewport.current!;
    const first = pane.querySelector("th")!;
    const wider = pane.scrollWidth > pane.clientWidth + 1;
    const frozen = pin && wider && first.offsetWidth <= pane.clientWidth / 2;
    if (pinned !== frozen || overflow !== wider) {
      setCanPin(wider && first.offsetWidth <= pane.clientWidth / 2);
      setOverflow(wider);
      return;
    }
    zoomAnchor.current = null;
    if (anchor.column) revealColumn(anchor.column);
    if (anchor.row) {
      const rect = anchor.row.getBoundingClientRect();
      pane.scrollTop +=
        rect.top + anchor.offset * rect.height - first.getBoundingClientRect().bottom;
    }
  }, [zoom, overflow, pinned, pin]);
  // Never show a suffix of a number as a complete value. Only inspect the
  // headers on horizontal scroll, regardless of the number of rows.
  useLayoutEffect(() => {
    const pane = viewport.current!;
    const headers = Array.from(pane.querySelectorAll("th"));
    if (!headers.length) return;
    const clipped = new Set<number>();
    let last = -1;
    let measuredWidth = pane.clientWidth;
    function clear(index: number) {
      pane.style.removeProperty("--cell-" + index);
      headers[index]?.removeAttribute("data-cut");
      headers[index]?.style.removeProperty("--visible-width");
      clipped.delete(index);
    }
    function update() {
      if (pane.scrollLeft === last) return;
      const scrolled = last !== -1 && measuredWidth === pane.clientWidth;
      last = pane.scrollLeft;
      const bounds = pane.getBoundingClientRect();
      const left = pinned ? headers[0]!.getBoundingClientRect().right : bounds.left;
      const right = bounds.left + pane.clientWidth;
      const edges = new Map<number, { side: string; width: number }>();
      headers.forEach((header, index) => {
        if (pinned && !index) return;
        const box = header.getBoundingClientRect();
        if (
          scrolled &&
          header === activeHeader.current &&
          (box.right <= left || box.left >= right)
        )
          activeHeader.current = null;
        if (box.width > right - left || box.right <= left || box.left >= right) return;
        if (box.left < left - 1)
          edges.set(index, { side: "start", width: box.right - left });
        else if (box.right > right + 1)
          edges.set(index, { side: "end", width: right - box.left });
      });
      for (const index of clipped) if (!edges.has(index)) clear(index);
      for (const [index, { side, width }] of edges) {
        const header = headers[index]!;
        header.style.setProperty("--visible-width", Math.floor(width) + "px");
        if (header.dataset.cut === side) continue;
        header.dataset.cut = side;
        pane.style.setProperty("--cell-" + index, "0");
        clipped.add(index);
      }
    }
    const measure = () => {
      const width = pane.clientWidth;
      if (
        width !== measuredWidth &&
        activeHeader.current &&
        pane.contains(activeHeader.current)
      ) {
        revealColumn(activeHeader.current);
      }
      measuredWidth = width;
      last = -1;
      update();
    };
    measure();
    pane.addEventListener("scroll", update, { passive: true });
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(pane);
    observer?.observe(pane.querySelector("table")!);
    return () => {
      observer?.disconnect();
      pane.removeEventListener("scroll", update);
      for (const index of clipped) clear(index);
    };
  }, [pinned, table, zoom, modes]);
  function focusColumn(index: number) {
    const button =
      viewport.current?.querySelectorAll<HTMLButtonElement>(".table-preview__sort")[index];
    if (!button) return;
    button.focus({ preventScroll: true });
    revealColumn(button.closest("th")!, index === 0);
  }
  function order(next?: Sort) {
    setSort(next);
    if (viewport.current) viewport.current.scrollTop = 0;
  }
  return (
    <dialog
      className="table-preview"
      tabIndex={-1}
      data-compact={columns.cells.length <= 3 || undefined}
      ref={dialog}
      aria-label={title}
      aria-modal="true"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
        if (e.key === "Escape") {
          e.preventDefault();
          onClose();
        }
      }}
      onClick={(e) => {
        if (e.target !== e.currentTarget) return;
        const r = e.currentTarget.getBoundingClientRect();
        if (
          e.clientX < r.left ||
          e.clientX > r.right ||
          e.clientY < r.top ||
          e.clientY > r.bottom
        )
          onClose();
      }}
    >
      <header>
        <svg
          className="table-preview__icon"
          aria-hidden="true"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        >
          <rect x="2" y="3" width="16" height="14" rx="2" />
          <path d="M2 8h16M2 12.5h16M8 8v9" />
        </svg>
        <strong>{title}</strong>
        <span>
          {zh
            ? rows.length + " 行数据 · " + columns.cells.length + " 列"
            : rows.length +
              (rows.length === 1 ? " data row · " : " data rows · ") +
              columns.cells.length +
              (columns.cells.length === 1 ? " column" : " columns")}
        </span>
        {sort && (
          <button
            type="button"
            onClick={() => {
              focusColumn(sort.column);
              order();
            }}
          >
            {reset}
          </button>
        )}
        {overflow && (
          <ChoiceMenu
            label={zh ? "定位列" : "Go to column"}
            className="table-preview__jump"
            maxListHeight={512}
            value={lastJump}
            caption={zh ? "定位列" : "Go to column"}
            options={columns.cells.map(({ label }, i) => ({
              value: String(i),
              label: label || (zh ? "第 " + (i + 1) + " 列" : "Column " + (i + 1)),
              icon: <small aria-hidden="true">{i + 1}</small>,
            }))}
            onChange={(index) => {
              setLastJump(index);
              focusColumn(Number(index));
            }}
          />
        )}
        {canPin && (
          <button
            className="table-preview__pin"
            aria-label={zh ? "固定首列" : "Pin first column"}
            type="button"
            aria-pressed={pin}
            onClick={() => setPin(!pin)}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
            >
              <rect x="1.5" y="2" width="13" height="12" rx="2" />
              <path d="M6 2v12M9 6h3m-3 4h3" />
              {pin && <path d="M4 4v8" strokeWidth="2" />}
            </svg>
            <span>{zh ? "固定首列" : "Pin first column"}</span>
          </button>
        )}
        <div className="table-preview__scale">
          <button
            type="button"
            disabled={zoom <= 75}
            aria-label={zh ? "缩小" : "Zoom out"}
            onClick={() => changeZoom(zoom - 25)}
          >
            −
          </button>
          <button
            type="button"
            aria-label={zh ? "重置缩放" : "Reset zoom"}
            onClick={() => changeZoom(100)}
          >
            {zoom}%
          </button>
          <button
            type="button"
            disabled={zoom >= 250}
            aria-label={zh ? "放大" : "Zoom in"}
            onClick={() => changeZoom(zoom + 25)}
          >
            +
          </button>
        </div>
        <TableGuide zh={zh} />
        <button type="button" aria-label={zh ? "关闭" : "Close"} onClick={onClose}>
          <CloseIcon />
        </button>
      </header>
      <div
        ref={viewport}
        className="table-preview__viewport"
        data-pinned={pinned || undefined}
        data-enlarged={zoom >= 175 || undefined}
        onFocus={(event) => {
          if (
            event.target === event.currentTarget ||
            event.target.closest(".table-preview__reveal")
          )
            return;
          const header = event.target.closest("th");
          if (
            header instanceof HTMLTableCellElement &&
            !event.target.closest('[role="listbox"]')
          ) {
            activeHeader.current = header;
            revealColumn(header);
          }
        }}
        tabIndex={0}
      >
        <table style={{ fontSize: zoom * 0.15 + "px" }}>
          <thead>
            <tr>
              {columns.cells.map(({ label, textAlign }, column) => {
                const current = sort?.column === column ? sort.direction : "none";
                const name =
                  label || (zh ? "第 " + (column + 1) + " 列" : "Column " + (column + 1));
                const view = display[column]!;
                const mode = modes[column] ?? "auto";
                return (
                  <th
                    key={column}
                    scope="col"
                    aria-sort={current}
                    style={{ textAlign }}
                    data-numeric={view.bars || undefined}
                  >
                    <div className="table-preview__heading" data-align={textAlign}>
                      <button
                        className="table-preview__sort"
                        aria-keyshortcuts="ArrowLeft ArrowRight Home End"
                        aria-description={
                          current === "none"
                            ? zh
                              ? "升序排列"
                              : "Sort ascending"
                            : current === "ascending"
                              ? zh
                                ? "降序排列"
                                : "Sort descending"
                              : reset
                        }
                        onKeyDown={(event) => {
                          if (
                            event.altKey ||
                            event.metaKey ||
                            event.ctrlKey ||
                            event.nativeEvent.isComposing
                          )
                            return;
                          const last = columns.cells.length - 1;
                          switch (event.key) {
                            case "ArrowLeft":
                              focusColumn(Math.max(0, column - 1));
                              break;
                            case "ArrowRight":
                              focusColumn(Math.min(last, column + 1));
                              break;
                            case "Home":
                              focusColumn(0);
                              break;
                            case "End":
                              focusColumn(last);
                              break;
                            default:
                              return;
                          }
                          event.preventDefault();
                        }}
                        data-short={name.length <= 5 || undefined}
                        type="button"
                        onClick={(event) => {
                          activeHeader.current = event.currentTarget.closest("th");
                          order(
                            current === "descending"
                              ? undefined
                              : {
                                  column,
                                  direction:
                                    current === "none" ? "ascending" : "descending",
                                },
                          );
                        }}
                      >
                        <span>
                          {name}
                          <svg
                            viewBox="0 0 14 16"
                            aria-hidden="true"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.6"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            {current !== "none" && <path d="M7 2v12" />}
                            {current !== "descending" && <path d="m3 6 4-4 4 4" />}
                            {current !== "ascending" && <path d="m3 10 4 4 4-4" />}
                          </svg>
                        </span>
                      </button>
                      {(view.category || view.bars) && (
                        <ChoiceMenu
                          className={
                            mode === "auto"
                              ? "table-column"
                              : "table-column table-column--set"
                          }
                          label={zh ? name + "的显示方式" : "Display " + name}
                          triggerIcon={columnIcon("display")}
                          value={mode}
                          options={[
                            {
                              value: "auto",
                              icon: columnIcon("auto"),
                              label: zh ? "自动" : "Automatic",
                            },
                            ...(view.category
                              ? [
                                  {
                                    value: "category",
                                    icon: columnIcon("category"),
                                    label: zh ? "分类着色" : "Category colors",
                                  },
                                ]
                              : []),
                            ...(view.bars
                              ? [
                                  {
                                    value: "bars",
                                    icon: columnIcon("bars"),
                                    label: zh ? "数值条" : "Data bars",
                                  },
                                ]
                              : []),
                            {
                              value: "text",
                              icon: columnIcon("text"),
                              label: zh ? "原文" : "Plain text",
                            },
                          ]}
                          onChange={(value) =>
                            setModes((current) => ({
                              ...current,
                              [column]: value as ColumnView,
                            }))
                          }
                        />
                      )}
                    </div>
                    <button
                      type="button"
                      tabIndex={-1}
                      className="table-preview__reveal"
                      aria-label={zh ? "显示完整列 · " + name : "Reveal column · " + name}
                      onClick={() => focusColumn(column)}
                    >
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 16 16"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.6"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="m10 4-4 4 4 4" />
                      </svg>
                      <span>{name}</span>
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {sorted.map(({ id, cells }) => (
              <tr key={id}>
                {cells.map((cell, i) => {
                  const { rendered, textAlign } = cell;
                  const { progress, tone } = display[i]?.paint(cell, modes[i]) ?? {};
                  return (
                    <td
                      key={i}
                      data-numeric={display[i]?.bars || undefined}
                      data-progress={progress}
                      data-measure={modes[i] === "bars" || undefined}
                      data-status={tone}
                      style={{ textAlign, "--table-progress": progress } as CSSProperties}
                    >
                      <span style={{ opacity: "var(--cell-" + i + ", 1)" }}>
                        {rendered}
                      </span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </dialog>
  );
}

function TableGuide({ zh }: { zh: boolean }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const title = zh ? "表格操作" : "Table controls";
  useLayoutEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (event.target instanceof Element && !root.current?.contains(event.target))
        setOpen(false);
    };
    document.addEventListener("pointerdown", close, true);
    return () => document.removeEventListener("pointerdown", close, true);
  }, [open]);
  return (
    <div
      ref={root}
      className="table-preview__guide"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (!open || event.key !== "Escape" || event.nativeEvent.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
      }}
    >
      <button
        type="button"
        aria-label={title}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={(e) => {
          e.currentTarget.focus({ preventScroll: true });
          setOpen(!open);
        }}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        >
          <circle cx="10" cy="10" r="8" />
          <path d="M7.6 7.6a2.5 2.5 0 1 1 4.2 1.8c-.8.7-1.8.9-1.8 2.2M10 14v.1" />
        </svg>
      </button>
      {open && (
        <section id={id} aria-label={title}>
          <strong>{zh ? "表头快捷键" : "Column header shortcuts"}</strong>
          <dl>
            {tableShortcuts(zh).map(([action, keys]) => (
              <div key={action}>
                <dt>{action}</dt>
                <dd>
                  {keys.map((key) => (
                    <kbd key={key}>{key}</kbd>
                  ))}
                </dd>
              </div>
            ))}
            <div>
              <dt>{zh ? "列显示方式" : "Column display"}</dt>
              <dd>{columnIcon("display")}</dd>
            </div>
          </dl>
        </section>
      )}
    </div>
  );
}
