import { watchTableHeader } from "./tableHeader";
import { DOMSerializer, type Node } from "@milkdown/kit/prose/model";
import { Plugin } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { TableView } from "@milkdown/kit/prose/tables";
import { calloutType, columnTone, isProgressColumn, progressValue } from "./tableStatus";

function plainCell(cell: Node) {
  const paragraph = cell.firstChild;
  const text = paragraph?.firstChild;
  return cell.childCount === 1 &&
    paragraph?.childCount === 1 &&
    text?.isText &&
    !text.marks.length
    ? (text.text ?? "")
    : "";
}

// TableView.update runs before its rows reconcile. Paint only those tables
// after ProseMirror has attached their cells. No document-wide decorations.
const pending = new WeakMap<EditorView, Set<WorkspaceResizableTableView>>();

const previewButtons = new WeakMap<Element, WorkspaceResizableTableView>();
export function tableForPreview(target: EventTarget) {
  if (target instanceof Element) return previewButtons.get(target)?.node;
}

export class WorkspaceResizableTableView extends TableView {
  private painted?: Node;
  private unwatch?: () => void;
  private readonly queue: Set<WorkspaceResizableTableView>;

  constructor(node: Node, cellMinWidth: number, view: EditorView) {
    super(node, cellMinWidth);
    this.dom.classList.add("milkdown-table-block", "workspace-table-scroll");
    this.dom.dataset.tableView = "resizable";
    this.table.classList.add("children");
    const doc = view.dom.ownerDocument;
    const frame = doc.createElement("div");
    frame.className = "workspace-table-frame";
    const open = doc.createElement("button");
    open.className = "workspace-table-preview";
    open.type = "button";
    open.contentEditable = "false";
    const openLabel = (
      view.dom.closest<HTMLElement>("[data-editor-locale]")?.dataset.editorLocale ??
      doc.documentElement.lang
    ).startsWith("en")
      ? "Enlarge table"
      : "放大表格";
    open.setAttribute("aria-label", openLabel);
    open.setAttribute("aria-haspopup", "dialog");
    const ns = "http://www.w3.org/2000/svg";
    const icon = doc.createElementNS(ns, "svg");
    icon.setAttribute("aria-hidden", "true");
    icon.setAttribute("viewBox", "0 0 24 24");
    const path = doc.createElementNS(ns, "path");
    path.setAttribute("d", "M14 4h6v6m0-6-6 6M10 20H4v-6m0 6 6-6");
    icon.append(path);
    open.append(icon);
    open.onmousedown = (event) => event.preventDefault();
    previewButtons.set(open, this);
    frame.append(open, this.dom);
    this.dom = frame;
    this.queue = pending.get(view) ?? new Set();
    pending.set(view, this.queue);
    this.queue.add(this);
  }

  stopEvent(event: Event) {
    return event.target instanceof Element && previewButtons.has(event.target);
  }

  override update(node: Node) {
    if (!super.update(node)) return false;
    this.queue.add(this);
    return true;
  }

  override ignoreMutation(record: Parameters<TableView["ignoreMutation"]>[0]) {
    if (
      record.type === "attributes" &&
      record.target === this.dom &&
      record.attributeName === "style"
    )
      return true;
    return super.ignoreMutation(record);
  }

  destroy() {
    this.unwatch?.();
    this.queue.delete(this);
  }

  paint() {
    if (this.node.childCount >= 9) this.unwatch ??= watchTableHeader(this.dom);
    else if (this.unwatch) {
      this.unwatch();
      this.unwatch = undefined;
    }
    const previous = this.painted;
    const header = this.node.firstChild;
    if (!header) return;
    const headers = header.content.content.map(plainCell);
    const columns = headers.map(columnTone);
    const progress = headers.map(isProgressColumn);
    const sameHeader = previous?.firstChild === header;
    const sameStructure = sameHeader && previous.childCount === this.node.childCount;
    this.painted = this.node;
    if (!columns.some(Boolean) && !progress.some(Boolean) && (!previous || sameHeader))
      return;
    this.node.forEach((row, _, index) => {
      if (!index || (sameStructure && row === previous.child(index))) return;
      const cells = this.contentDOM.rows[index]?.cells;
      row.forEach((cell, _, column) => {
        const el = cells?.[column];
        if (!el) return;
        const text = columns[column] || progress[column] ? plainCell(cell) : "";
        const tone = columns[column]?.(text.trim());
        const amount = progress[column] ? progressValue(text) : undefined;
        if (amount !== el.dataset.progress) {
          if (amount) {
            el.dataset.progress = amount;
            el.style.setProperty("--table-progress", amount);
          } else {
            delete el.dataset.progress;
            el.style.removeProperty("--table-progress");
          }
        }
        if (tone === el.dataset.status) return;
        if (tone) el.dataset.status = tone;
        else delete el.dataset.status;
      });
    });
  }
}

function flush(view: EditorView) {
  const queue = pending.get(view);
  if (!queue?.size) return;
  for (const table of queue) table.paint();
  queue.clear();
}

export function tableStatusView() {
  return new Plugin({
    props: {
      nodeViews: {
        blockquote(quote, view) {
          const { dom, contentDOM } = DOMSerializer.renderSpec(
            view.dom.ownerDocument,
            quote.type.spec.toDOM!(quote),
          );

          function paintQuote(node: Node) {
            if (!(dom instanceof HTMLElement)) return;
            const p = node.firstChild;
            const first = p?.type.name === "paragraph" ? p.firstChild : null;
            const marker =
              first?.isText &&
              !first.marks.length &&
              (p?.childCount === 1 ||
                first.text?.includes("\n") ||
                p?.maybeChild(1)?.type.name === "hardbreak")
                ? calloutType(first.text ?? "")
                : undefined;
            if (marker) dom.setAttribute("data-callout", marker);
            else dom.removeAttribute("data-callout");
          }
          paintQuote(quote);
          return {
            dom,
            contentDOM,
            update(next) {
              if (!next.sameMarkup(quote)) return false;
              paintQuote(next);
              return true;
            },
            ignoreMutation: (r) =>
              r.type === "attributes" &&
              r.target === dom &&
              r.attributeName === "data-callout",
          };
        },
        table_cell(cell, view) {
          const { dom, contentDOM } = DOMSerializer.renderSpec(
            view.dom.ownerDocument,
            cell.type.spec.toDOM!(cell),
          );
          return {
            dom,
            contentDOM,
            ignoreMutation: (record) =>
              record.type === "attributes" &&
              record.target === dom &&
              (record.attributeName === "data-status" ||
                record.attributeName === "data-progress" ||
                (record.attributeName === "style" &&
                  (dom.hasAttribute("data-progress") ||
                    !!record.oldValue?.includes("--table-progress")))),
          };
        },
      },
    },
    view(view) {
      flush(view);
      // The view can reconfigure its plugins while keeping existing TableViews.
      // Keep the per-view queue until the editor is garbage collected.
      return { update: flush };
    },
  });
}
