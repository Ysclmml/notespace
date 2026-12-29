import { closeHistory } from "@milkdown/kit/prose/history";
import { Fragment, Slice, type Node, type Schema } from "@milkdown/kit/prose/model";
import {
  TextSelection,
  type EditorState,
  type Transaction,
} from "@milkdown/kit/prose/state";
import { CellSelection } from "@milkdown/kit/prose/tables";

interface Origin {
  table: Node;
  tablePosition: number;
  rowIndex: number;
  columnIndex: number;
  rows: number;
  columns: number;
}

export interface GridPaste {
  transaction: Transaction;
  state: EditorState;
  confirmation?: string;
  preview?: string[][];
}

const maxCells = 10000;

// Spreadsheet TSV quotes embedded tabs, newlines and doubled quotes. A final
// record separator is optional and a final field separator is meaningful.
function parseTsv(text: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let count = 0;
  for (let i = 0; i <= text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') {
        if (ch === undefined) return null;
        field += ch;
      } else if (text[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        quoted = false;
      }
    } else if (ch === '"' && !field) {
      quoted = true;
    } else if (ch === "\t" || ch === "\n" || ch === undefined) {
      if (++count > maxCells) return null;
      row.push(field);
      field = "";
      if (ch !== "\t") {
        rows.push(row);
        row = [];
        if (i === text.length - 1) break;
      }
    } else field += ch;
  }
  return rows;
}

function htmlGrid(html: string) {
  const root = document.createElement("template");
  root.innerHTML = html;
  const tables = root.content.querySelectorAll("table");
  const table = tables[0];
  if (!table) return undefined;
  root.content.querySelectorAll("script,style").forEach((n) => n.remove());
  table.remove();
  if (root.content.textContent?.trim() || root.content.querySelector("img,table"))
    return undefined;
  if (tables.length !== 1 || table.querySelector("caption,img,svg,video")) return null;
  const rows = Array.from(table.rows);
  if (!rows.length || rows.length > maxCells) return null;
  const grid = rows.map(() => [] as string[]);
  let expanded = false;
  let count = 0;
  for (const [r, row] of rows.entries()) {
    const fields = grid[r]!;
    let c = 0;
    for (const cell of row.cells) {
      while (fields[c] !== undefined) c++;
      const height =
        cell.rowSpan ||
        (row.parentElement as HTMLTableSectionElement).rows.length - row.sectionRowIndex;
      const width = cell.colSpan;
      count += width * height;
      if (
        count > maxCells ||
        height < 1 ||
        r + height > rows.length ||
        rows[r + height - 1]?.parentElement !== row.parentElement
      )
        return null;
      expanded ||= width > 1 || height > 1;
      cell.querySelectorAll("br").forEach((n) => n.replaceWith("\n"));
      cell.querySelectorAll("p + p,div + div").forEach((n) => n.before("\n"));
      // GFM cannot encode a span. Retain the value once and leave the
      // remaining positions blank. Occupancy is separate from text length.
      for (let y = r; y < r + height; y++) {
        for (let x = c; x < c + width; x++) {
          if (grid[y]![x] !== undefined) return null;
          grid[y]![x] = y === r && x === c ? (cell.textContent ?? "") : "";
        }
      }
      c += width;
    }
    if (Array.from(fields).some((v) => v === undefined)) return null;
  }
  return { grid, expanded };
}

function cellContent(schema: Schema, value: string) {
  const nodes: Node[] = [];
  // Milkdown reserves lowercase br variants for blank paragraphs.
  for (const [i, line] of value.split("\n").entries()) {
    if (i) nodes.push(schema.nodes.html!.create({ value: "<BR>" }));
    if (line) nodes.push(schema.text(line));
  }
  return Fragment.fromArray(nodes);
}

export function prepareGridPaste(
  state: EditorState,
  origin: Origin | null,
  plain: string,
  html: string,
  zh: boolean,
  literal = false,
): GridPaste | string | null {
  const { selection, schema } = state;
  const { $from, $to } = selection;
  const blank =
    selection.empty && $from.parent.type.name === "paragraph" && !$from.parent.content.size;
  const hasTable = /<table[\s>]/i.test(html);
  const hasSpans =
    hasTable && /<t[dh]\b[^>]*\s(?:col|row)span\s*=\s*["']?\s*(?!1\b)\d/i.test(html);
  // Never let the generic HTML parser silently discard spans. A replacement
  // must cover a whole paragraph, not unselected text either side of the caret.
  if (!origin && !blank && !hasSpans) return null;
  const parsed = hasTable ? htmlGrid(html) : undefined;
  const fullParagraph =
    $from.parent.type.name === "paragraph" &&
    $from.sameParent($to) &&
    !$from.parentOffset &&
    $to.parentOffset === $to.parent.content.size;
  if (
    !origin &&
    (!fullParagraph ||
      !$from
        .node(-1)
        .canReplaceWith($from.index(-1), $from.index(-1) + 1, schema.nodes.table!))
  )
    return hasSpans && (!parsed || parsed.expanded)
      ? zh
        ? "请在空段落或选中整段后粘贴合并表格。"
        : "Paste a merged table into an empty or fully selected paragraph."
      : null;
  if (!origin && !blank && parsed && !parsed.expanded) return null;
  const text = plain.replace(/\r\n?/g, "\n");
  let grid = parsed === null ? null : parsed?.grid;
  if (grid === undefined && (origin || hasSpans) && hasTable)
    return zh ? "请选择一张完整的表格。" : "Select one complete table.";
  if (
    !literal &&
    grid === undefined &&
    text.includes("\t") &&
    (!html || !/<table[\s>]/i.test(html))
  ) {
    grid = parseTsv(text);
    if (
      !origin &&
      (!grid ||
        grid.length < 2 ||
        (grid[0]?.length ?? 0) < 2 ||
        grid.some((row) => row.length !== grid?.[0]?.length))
    )
      return null;
  }
  if (grid === undefined) {
    if (!origin || !text || (!/[\n|]/.test(text) && !(selection instanceof CellSelection)))
      return null;
    if (selection instanceof CellSelection) grid = [[text]];
    else {
      if (!$from.sameParent($to))
        return zh ? "请在一个单元格中粘贴文本。" : "Paste text within one cell.";
      const transaction = closeHistory(state.tr)
        .replaceSelection(new Slice(cellContent(schema, text), 0, 0))
        .setMeta("uiEvent", "paste");
      return { transaction, state };
    }
  }

  const width = grid?.[0]?.length;
  if (!grid || !width || grid.some((row) => row.length !== width)) {
    return zh
      ? "无法完整粘贴，请检查行列跨度、内容和大小。"
      : "Check for overlapping spans, uneven rows or an oversized table.";
  }
  const startRow = origin?.rowIndex ?? 0;
  const startColumn = origin?.columnIndex ?? 0;
  const rows = Math.max(origin?.rows ?? 2, startRow + grid.length);
  const columns = Math.max(origin?.columns ?? 1, startColumn + width);
  if (rows * columns > maxCells)
    return zh ? "表格过大，请使用源码粘贴。" : "Table too large. Paste in source mode.";
  const selected = new Set<Node>();
  if (selection instanceof CellSelection)
    selection.forEachCell((cell) => selected.add(cell));
  else if (
    origin &&
    $from.sameParent($to) &&
    !$from.parentOffset &&
    $to.parentOffset === $to.parent.content.size
  )
    selected.add($from.node(-1));
  let overwritten = 0;
  const nextRows: Node[] = [];
  let caret = (origin?.tablePosition ?? $from.before()) + 4;
  for (let r = 0; r < rows; r++) {
    const oldRow = origin?.table.maybeChild(r);
    const values = grid[r - startRow];
    if (oldRow && !values && columns === origin?.columns) {
      nextRows.push(oldRow);
      if (r < startRow) caret += oldRow.nodeSize;
      continue;
    }
    const nextCells: Node[] = [];
    for (let c = 0; c < columns; c++) {
      const old = oldRow?.maybeChild(c);
      const value = values?.[c - startColumn];
      const cell = (r ? schema.nodes.table_cell : schema.nodes.table_header)!;
      const next =
        old && value === undefined
          ? old
          : cell.createChecked(
              old?.attrs ?? {
                alignment:
                  origin?.table.firstChild?.maybeChild(c)?.attrs.alignment ?? "left",
              },
              schema.nodes.paragraph!.create(null, cellContent(schema, value ?? "")),
            );
      if (old && old.firstChild?.content.size && !selected.has(old) && !old.eq(next))
        overwritten++;
      if (r === startRow && c < startColumn) caret += next.nodeSize;
      nextCells.push(next);
    }
    const row = (r ? schema.nodes.table_row : schema.nodes.table_header_row)!.createChecked(
      oldRow?.attrs,
      nextCells,
    );
    if (r < startRow) caret += row.nodeSize;
    nextRows.push(row);
  }
  const table = schema.nodes.table!.createChecked(origin?.table.attrs, nextRows);
  const transaction = closeHistory(state.tr).setMeta("uiEvent", "paste");
  if (origin)
    transaction.replaceWith(
      origin.tablePosition,
      origin.tablePosition + origin.table.nodeSize,
      table,
    );
  else transaction.replaceWith($from.before(), $from.after(), table);
  transaction.setSelection(TextSelection.create(transaction.doc, caret));
  const warnings: string[] = [];
  if (!origin && !blank)
    warnings.push(zh ? "替换选中的整段文字" : "Replace the selected paragraph");
  if (parsed?.expanded)
    warnings.push(
      zh
        ? "合并单元格将展开，内容保留在左上格，其余留空"
        : "Merged cells will expand. Only the top-left cell keeps its content",
    );
  if (origin && (rows > origin.rows || columns > origin.columns))
    warnings.push(
      zh
        ? "扩展为 " + rows + " 行 × " + columns + " 列"
        : "Expand to " + rows + " × " + columns,
    );
  if (overwritten)
    warnings.push(
      zh
        ? "覆盖 " + overwritten + " 个有内容的单元格"
        : "Overwrite " + overwritten + " populated cells",
    );
  return {
    transaction,
    state,
    confirmation: warnings.join(zh ? "。" : ". "),
    preview: warnings.length ? grid : undefined,
  };
}
