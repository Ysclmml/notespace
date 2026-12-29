import type { Node } from "@milkdown/kit/prose/model";
import { markdownTable } from "markdown-table";

// A conservative subset of Milkdown's current Markdown output. Keep
// ambiguous escapes, padding, fence extension and autolinking in remark.
const unsafeText = /[\p{Cc}!#$&*<=>@[\]\\_`|~]|^[-+]|^\d+[.)]|[Ww]\.|[ps]:\//u;
const localPath = /^[\p{L}\p{N}./%#-]+$/u;
const imagePath = /^[\p{L}\p{N}./%#_() -]+$/u;
const imageLabel = /^[\p{L}\p{N}._() -]*$/u;
const fence = "```";

export function isList(block: Node | undefined): boolean {
  return block?.type.name === "bullet_list" || block?.type.name === "ordered_list";
}

// In a tight list each item starts with exactly one line. A nested list
// continues at the width of that item's marker (including 10., 100., ...).
function literalList(list: Node, indent = ""): string | undefined {
  if (list.attrs.spread !== false || !list.childCount || indent.length > 48) return;
  const ordered = list.type.name === "ordered_list";
  const start = list.attrs.order;
  if (ordered && (!Number.isSafeInteger(start) || start < 0)) return;
  const lines: string[] = [];
  for (let i = 0; i < list.childCount; i++) {
    const item = list.child(i);
    const p = item.firstChild;
    if (
      item.type.name !== "list_item" ||
      item.marks.length ||
      (item.attrs.checked != null && typeof item.attrs.checked !== "boolean") ||
      item.attrs.spread !== false ||
      item.childCount > 2 ||
      p?.type.name !== "paragraph"
    )
      return;
    const label = literalBlock(p);
    if (!label) return;
    const marker = ordered ? String(start + i) + ". " : "* ";
    const check = item.attrs.checked;
    const task = check == null ? "" : check ? "[x] " : "[ ] ";
    lines.push(indent + marker + task + label);
    if (item.childCount === 2) {
      const sub = item.child(1);
      if (!isList(sub) || sub.marks.length) return;
      const nested = literalList(sub, indent + " ".repeat(marker.length));
      if (!nested) return;
      lines.push(nested);
    }
  }
  return lines.join("\n");
}

// Use remark-gfm's formatter for column widths and alignment. Only skip
// mdast construction for rectangular tables of unambiguous single lines.
function literalTable(table: Node): string | undefined {
  const width = table.firstChild?.childCount;
  if (!width) return;
  const rows: string[][] = [];
  const align: (string | null)[] = [];
  for (const row of table.content.content) {
    const header = rows.length === 0;
    if (
      row.marks.length ||
      row.childCount !== width ||
      row.type.name !== (header ? "table_header_row" : "table_row")
    )
      return;
    const line: string[] = [];
    for (const cell of row.content.content) {
      const p = cell.firstChild;
      if (
        cell.type.name !== (header ? "table_header" : "table_cell") ||
        cell.marks.length ||
        cell.attrs.colspan !== 1 ||
        cell.attrs.rowspan !== 1 ||
        cell.childCount !== 1 ||
        p?.type.name !== "paragraph"
      )
        return;
      // The preserve-empty-line plugin emits a break for an empty paragraph
      // inside a cell. It can never be the document's trailing paragraph.
      const text = p.childCount ? literalBlock(p) : "<br />";
      if (!text || text.includes("|")) return;
      if (header) align.push(cell.attrs.alignment);
      line.push(text);
    }
    rows.push(line);
  }
  return markdownTable(rows, { align });
}

function literalBlock(block: Node): string | undefined {
  if (block.marks.length) return;
  if (isList(block)) return literalList(block);
  if (block.type.name === "table") return literalTable(block);
  if (block.type.name === "code_block") {
    const language: string = block.attrs.language ?? "";
    const text = block.firstChild?.text ?? "";
    if (block.childCount !== 1 || !/^[a-zA-Z0-9-]*$/u.test(language)) return;
    if (language.toLowerCase() === "latex") {
      if (!text.includes("$$")) return "$$\n" + text + "\n$$";
    } else if (!text.includes(fence)) {
      return fence + language + "\n" + text + "\n" + fence;
    }
    return;
  }

  const heading = block.type.name === "heading";
  if (!heading && block.type.name !== "paragraph") return;
  if (
    heading &&
    (!Number.isInteger(block.attrs.level) || block.attrs.level < 1 || block.attrs.level > 6)
  )
    return;
  let text = "";
  let previousLink = false;
  for (const child of block.content.content) {
    // A photo per section otherwise forces a separate remark serializer
    // invocation for each paragraph, including the before-edit snapshot.
    if (
      !heading &&
      block.childCount === 1 &&
      child.type.name === "image" &&
      !child.marks.length &&
      child.attrs.src &&
      imagePath.test(child.attrs.src) &&
      typeof child.attrs.alt === "string" &&
      imageLabel.test(child.attrs.alt) &&
      child.attrs.alt.trim() === child.attrs.alt &&
      (!child.attrs.title || imageLabel.test(child.attrs.title))
    ) {
      // remark escapes emphasis inside labels, but treats destinations
      // and quoted titles as opaque. A space selects the angle-bracket form.
      const { alt, src, title } = child.attrs;
      const url = src.includes(" ")
        ? "<" + src + ">"
        : /[()]/u.test(src)
          ? src.replace(/[()]/gu, "\\$&")
          : src;
      const suffix = title ? ' "' + title + '"' : "";
      const label = alt.includes("_") ? alt.replaceAll("_", "\\_") : alt;
      return "![" + label + "](" + url + suffix + ")";
    }
    if (
      !heading &&
      block.childCount === 1 &&
      child.isText &&
      child.text &&
      child.marks.length === 1 &&
      child.marks[0]?.type.name === "inlineCode" &&
      child.text.trim() === child.text &&
      !/[\x60\r\n]/u.test(child.text)
    )
      return "`" + child.text + "`";
    if (child.isText && child.text && !unsafeText.test(child.text)) {
      if (!child.marks.length) {
        text += child.text;
        previousLink = false;
      } else {
        const link = child.marks[0];
        if (
          !heading &&
          block.childCount === 1 &&
          child.marks.length === 1 &&
          link?.type.name === "strong" &&
          link.attrs.marker === "*" &&
          child.text.trim() === child.text
        )
          return "**" + child.text + "**";
        if (
          previousLink ||
          child.marks.length !== 1 ||
          link?.type.name !== "link" ||
          link.attrs.title ||
          !link.attrs.href ||
          !localPath.test(link.attrs.href) ||
          child.text.trim() !== child.text
        )
          return;
        previousLink = true;
        text += "[" + child.text + "](" + link.attrs.href + ")";
      }
    } else if (child.type.name === "math_inline" && !child.marks.length) {
      const value: string = child.attrs.value;
      if (!value || /[$\r\n]/u.test(value) || value.trim() !== value || text.endsWith("$"))
        return;
      previousLink = false;
      text += "$" + value + "$";
    } else return;
  }
  if (!text || text.trim() !== text) return;
  return heading ? "#".repeat(block.attrs.level) + " " + text : text;
}

export function literalMarkdown(
  blocks: readonly Node[],
  fallback?: (blocks: readonly Node[]) => string,
): string | undefined {
  if (!blocks.length) return;
  const lines: string[] = [];
  let start = 0;
  for (let i = 0; i <= blocks.length; i++) {
    const block = blocks[i];
    // Adjacent lists can change one another's markers. Keep the run intact.
    if (block && isList(block) && (isList(blocks[i - 1]) || isList(blocks[i + 1])))
      continue;
    const line = block && literalBlock(block);
    if (block && !line) continue;
    if (start < i) {
      if (!fallback) return;
      const result = fallback(blocks.slice(start, i));
      if (!result.endsWith("\n") || result.endsWith("\n\n")) return;
      lines.push(result.slice(0, -1));
    }
    if (line) lines.push(line);
    start = i + 1;
  }
  return lines.join("\n\n") + "\n";
}
