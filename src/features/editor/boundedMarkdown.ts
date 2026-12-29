import type { Parser, Processor } from "unified";
import type { RemarkParser } from "@milkdown/kit/transformer";

type Root = ReturnType<RemarkParser["parse"]>;
type Positioned = { position?: Root["position"]; children?: readonly Positioned[] };

// Only the tokenizer runs in pieces. Keep one tree and one pass through all
// remark plugins, the Milkdown schema, heading IDs and the editor's history.
export function boundedMarkdown(this: Processor) {
  // unified's plugin context erases the tree type. Milkdown installs
  // remark-parse before this plugin.
  const parse = this.parser as Parser<Root> | undefined;
  if (!parse) return;
  this.parser = (source, file) => {
    // Definitions can change how an earlier paragraph is tokenized.
    if (source.length < 48_000 || source.includes("]:") || /\r(?!\n)/u.test(source))
      return parse(source, file);
    let root: Root | undefined;
    let start = 0;
    let lines = 0;
    const headings = /\n\r?\n(#{1,6}[ \t][^\r\n]*)/gu; // ATX after a blank line
    for (const match of source.matchAll(headings)) {
      const end = match.index + match[0].length;
      const boundary = end - match[1]!.length;
      if (boundary - start < 4_096) continue;
      // Include the next heading as a witness. Inside a fence, display math
      // or raw HTML the parser won't see a top-level heading at this offset.
      const part = parse(source.slice(start, end), file);
      const last = part.children.pop();
      if (last?.type !== "heading" || last.position?.start.offset !== boundary - start)
        return parse(source, file);
      if (!root) root = part;
      else append(root, part, start, lines);
      lines += last.position.start.line - 1;
      start = boundary;
    }
    if (!root) return parse(source, file);
    append(root, parse(source.slice(start), file), start, lines);
    return root;
  };
}

// Offsets belong to the full source (including CRLF and UTF-16 pairs).
// In particular, Milkdown reads emphasis markers directly from the file.
function append(root: Root, part: Root, offset: number, lines: number) {
  function shift(node: Positioned) {
    if (node.position) {
      for (const point of [node.position.start, node.position.end]) {
        point.line += lines;
        if (point.offset !== undefined) point.offset += offset;
      }
    }
    node.children?.forEach(shift);
  }
  shift(part);
  if (root.position && part.position) root.position.end = part.position.end;
  for (const node of part.children) root.children.push(node);
}
