import type { Node } from "@milkdown/kit/prose/model";
import { isList, literalMarkdown } from "./literalMarkdown";
import { sharedTextChange } from "./sharedTextChange";

type Parse = (markdown: string) => Node;
const plain = /^[\p{L}\p{N}][\p{L}\p{N} ，。、；：！？（）「」｜]*$/u;

// A cache hit proves only this exact immutable block at this source offset.
// Never retain a document string (including a dependent substring) in it.
const verified = new WeakMap<Node, string>();

function paragraphRun(
  doc: Node,
  index: number,
  before: string,
  offset: number,
  limit: number,
  parse: Parse,
) {
  const nodes: Node[] = [];
  const lines: string[] = [];
  let end = offset,
    size = 0;
  while (end < limit && nodes.length < 16 && index + nodes.length < doc.childCount) {
    const block = doc.child(index + nodes.length);
    if (block.type.name !== "paragraph") break;
    const stop = before.indexOf("\n\n", end);
    if (stop <= end || stop + 2 > limit || stop - offset > 8192) break;
    const line = before.slice(end, stop);
    if (line.trim() !== line || /[\n\r<>\\]/u.test(line) || line.startsWith("$$")) break;
    lines.push(line);
    nodes.push(block);
    size += block.nodeSize;
    end = stop + 2;
  }
  if (!nodes.length) return;
  const parsed = parse(lines.join("\n\n"));
  if (
    parsed.childCount !== nodes.length ||
    !nodes.every((node, i) => parsed.child(i).eq(node))
  )
    return;
  nodes.forEach((node, i) => {
    if (lines[i]!.length <= 512) verified.set(node, Array.from(lines[i]!).join(""));
  });
  return { count: nodes.length, end, size };
}

// Both slices must consist solely of independent single-line paragraphs.
// Never infer boundaries through fences, tables, references or lists.
function replaceParagraphs(
  doc: Node,
  index: number,
  pos: number,
  oldText: string,
  newText: string,
  parse: Parse,
) {
  if (!oldText || !newText || oldText.length + newText.length > 8192) return;
  const original = oldText.split("\n\n"),
    next = newText.split("\n\n");
  if (
    original.length + next.length > 16 ||
    index + original.length > doc.childCount ||
    [...original, ...next].some(
      (line) => !line || line.trim() !== line || /[\n\r<>\\$]/u.test(line),
    )
  )
    return;
  const before = parse(oldText);
  if (
    before.childCount !== original.length ||
    !before.content.content.every(
      (block, i) => block.type.name === "paragraph" && block.eq(doc.child(index + i)),
    )
  )
    return;
  const after = parse(newText);
  if (
    after.childCount !== next.length ||
    !after.content.content.every(
      (block) => block.type.name === "paragraph" && block.childCount,
    )
  )
    return;
  const content = doc.content
    .cut(0, pos)
    .append(after.content)
    .append(doc.content.cut(pos + before.content.size));
  return doc.copy(content);
}

// Use the editor's own parser, including its mark and escape rules. An
// isolated line cannot resolve definitions or close a multi-line construct.
function isolatedParagraph(line: string, parse: Parse) {
  if (
    !line ||
    line.length > 8192 ||
    line.trim() !== line ||
    /[\n\r<>\\]/u.test(line) ||
    line.startsWith("$$")
  )
    return;
  const doc = parse(line);
  const block = doc.firstChild;
  if (doc.childCount === 1 && block?.type.name === "paragraph" && block.childCount)
    return block;
}

// A source edit can target the same words inside a fence, quote or duplicate
// paragraph. Prove the Markdown offset from the start of this exact PM tree.
// Stop on the first ambiguous block or separator.
export function sourceParagraphChange(
  doc: Node,
  before: string,
  after: string,
  parse?: Parse,
) {
  const change = sharedTextChange(before, after);
  if (!change) return;
  const start = change.from ? before.lastIndexOf("\n", change.from - 1) + 1 : 0;
  const newline = before.indexOf("\n", change.to);
  const end = newline < 0 ? before.length : newline;
  if (
    change.to - change.from > 8192 ||
    change.insert.length > 8192 ||
    (start && !before.startsWith("\n\n", start - 2)) ||
    (end < before.length - 1 && !before.startsWith("\n\n", end))
  )
    return;

  let offset = 0;
  let position = 1;
  let checked = 0;
  for (let index = 0; index < doc.childCount; index++) {
    const node = doc.child(index);
    if (offset === start) {
      if (node.type.name !== "paragraph") return;
      const line = before.slice(start, end);
      const next = after.slice(start, end + after.length - before.length);
      if (line.includes("\n") || next.includes("\n")) {
        if (
          !parse ||
          before.includes("\\[") ||
          before.includes("\\(") ||
          before.includes("]:") ||
          next.includes("]:")
        )
          return;
        const document = replaceParagraphs(doc, index, position - 1, line, next, parse);
        if (document) return { document };
        return;
      }
      const literal =
        node.childCount === 1 &&
        node.firstChild?.isText &&
        !node.firstChild.marks.length &&
        node.firstChild.text === line;
      if (
        literal &&
        plain.test(line) &&
        plain.test(next) &&
        !line.endsWith(" ") &&
        !next.endsWith(" ")
      ) {
        return {
          from: position + change.from - offset,
          to: position + change.to - offset,
          insert: change.insert,
        };
      }
      if (
        !parse ||
        before.includes("\\[") ||
        before.includes("\\(") ||
        ((line.includes("[") || next.includes("[")) &&
          (before.includes("]:") || next.includes("]:")))
      )
        return;
      if (!(literal && plain.test(line)) && !isolatedParagraph(line, parse)?.eq(node))
        return;
      const replacement = isolatedParagraph(next, parse);
      if (!replacement || !node.sameMarkup(replacement)) return;
      if (node.eq(replacement)) return { document: doc };
      // A ReplaceStep for the very same text drops history steps inside
      // its range. Mark steps instead have an empty position map.
      if (
        node.childCount + replacement.childCount <= 64 &&
        node.content.content.every((child) => child.isText) &&
        replacement.content.content.every((child) => child.isText) &&
        node.textContent === replacement.textContent
      )
        return { position, marks: replacement };
      // Share every untouched block. The normal ProseMirror diff below the
      // caller will then map history around the smallest changed inline range.
      return { document: doc.copy(doc.content.replaceChild(index, replacement)) };
    }
    // Tables and lists often use different spacing or bullet styles on
    // disk. Verify their exact extent before advancing past them.
    const container =
      isList(node) || node.type.name === "table" || node.type.name === "blockquote";
    if (
      !container &&
      node.type.name !== "heading" &&
      node.type.name !== "paragraph" &&
      node.type.name !== "code_block"
    )
      return;
    const literal = literalMarkdown([node]);
    if (
      literal &&
      before.startsWith(literal, offset) &&
      before[offset + literal.length] === "\n"
    ) {
      offset += literal.length + 1;
    } else {
      const known = verified.get(node);
      if (
        known &&
        before.startsWith(known, offset) &&
        before.startsWith("\n\n", offset + known.length)
      ) {
        offset += known.length + 2;
        if (offset > start) return;
        position += node.nodeSize;
        continue;
      }
      // A second edit may follow a paragraph already containing mixed marks.
      // Bound the verification cost even for a document full of rich text.
      if (!parse || ++checked > 4) return;
      if (node.type.name === "paragraph") {
        const run = paragraphRun(doc, index, before, offset, start, parse);
        if (!run) return;
        index += run.count - 1;
        offset = run.end;
        position += run.size;
        continue;
      }
      const stop = before.indexOf("\n\n", offset);
      if (stop <= offset || stop > start || stop - offset > 8192) return;
      const block = before.slice(offset, stop);
      if (!container || /[<>\\]/u.test(block)) return;
      const parsed = parse(block);
      if (parsed.childCount !== 1 || !parsed.firstChild?.eq(node)) return;
      offset = stop + 2;
    }
    if (offset > start) return;
    position += node.nodeSize;
  }
}
