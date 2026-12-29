import { Fragment, type Node } from "@milkdown/kit/prose/model";
import { isList, literalMarkdown } from "./literalMarkdown";

const BLOCKS_PER_PART = 64;

interface Part {
  blocks: readonly Node[];
  markdown: string;
  reusable: boolean;
}

// Milkdown consults the live view's lastChild for empty paragraphs. Check
// for those once per new part, not on every key in an unrelated paragraph.
function makePart(blocks: readonly Node[], markdown: string): Part {
  const reusable = !blocks.some(
    (block) => block.type.name === "paragraph" && !block.content.size,
  );
  return { blocks, markdown, reusable };
}

function matches(part: Part, blocks: readonly Node[], start: number, size: number) {
  if (!part.reusable || part.blocks.length !== size) return false;
  for (let i = 0; i < size; i++) if (part.blocks[i] !== blocks[start + i]) return false;
  return true;
}

// Milkdown's root uses a blank line after these blocks. Keep context-sensitive
// neighbours (notably consecutive lists) together, even if a part grows large.
function canEndPart(block: Node, next: Node): boolean {
  if (block.marks.length || next.marks.length) return false;
  switch (block.type.name) {
    case "heading":
    case "paragraph":
      return (
        /\S$/u.test(block.lastChild?.text ?? "") ||
        (block.type.name === "paragraph" &&
          block.childCount === 1 &&
          block.firstChild?.type.name === "image" &&
          !block.firstChild.marks.length)
      );
    case "ordered_list":
    case "bullet_list":
      return !isList(next);
    case "table":
    case "code_block":
      return true;
    default:
      return false;
  }
}

// One snapshot per mounted editor. ProseMirror shares immutable subtrees, so a
// selection change costs nothing and a text edit only invalidates its own part.
export class VisualMarkdownSerializer {
  private parts = new Map<Node, Part>();
  private hasSerialized = false;
  private preparation?: { doc: Node; offset: number; scan: number };

  clear() {
    this.preparation = undefined;
    this.parts = new Map();
    this.hasSerialized = false;
  }

  // Only stage independent literal parts. Never invoke Milkdown, join the
  // document or publish a value here. A real edit takes over synchronously.
  *prepare(doc: Node): Generator<void> {
    const blocks = doc.content.content;
    if (this.hasSerialized || blocks.length < BLOCKS_PER_PART * 2) return;
    // Scrolling or losing focus cancels the timer. Continue only on the
    // same immutable document, including slices that had no literal parts.
    if (this.preparation?.doc !== doc) {
      this.clear();
      this.preparation = { doc, offset: 0, scan: BLOCKS_PER_PART };
    }
    const progress = this.preparation;
    while (this.preparation === progress && progress.offset < blocks.length) {
      const start = progress.offset;
      // A boundary delayed by an inline atom or a run of lists shifts all
      // later parts. Follow serialize's first pass, yielding on long runs.
      let end = Math.min(progress.scan, blocks.length);
      const limit = end + BLOCKS_PER_PART;
      while (
        end < blocks.length &&
        end < limit &&
        !canEndPart(blocks[end - 1]!, blocks[end]!)
      )
        end++;
      if (end === limit && end < blocks.length) {
        progress.scan = end;
        yield;
        continue;
      }
      progress.offset = end;
      progress.scan = end + BLOCKS_PER_PART;
      const last = doc.child(end - 1);
      if (end - start <= BLOCKS_PER_PART * 2) {
        const slice = blocks.slice(start, end);
        // A single large table or fence shouldn't monopolise the idle slice.
        if (slice.reduce((size, block) => size + block.nodeSize, 0) <= 16_384) {
          const markdown = literalMarkdown(slice);
          if (markdown !== undefined) this.parts.set(last, makePart(slice, markdown));
        }
      }
      yield;
    }
  }

  serialize(doc: Node, stringify: (doc: Node) => string): string {
    const prepared = this.preparation;
    this.preparation = undefined;
    const blocks = doc.content.content;
    // An unchanged, fully staged tree needs no second block walk. The map
    // is filled in order, with disjoint slices. A skipped slice or duplicate
    // last node always leaves the total shorter than the original tree.
    if (prepared?.doc === doc && prepared.offset === blocks.length) {
      let used = 0;
      const output: string[] = [];
      for (const part of this.parts.values()) {
        used += part.blocks.length;
        output.push(part.markdown);
      }
      if (used === blocks.length) {
        this.hasSerialized = true;
        return output.join("\n");
      }
    }
    if (blocks.length < BLOCKS_PER_PART * 2) {
      this.clear();
      return stringify(doc);
    }

    // Anchor by the last immutable block, not its numeric offset. Inserting
    // a paragraph near the start should not invalidate every subsequent part.
    const render = (slice: readonly Node[]) =>
      stringify(doc.copy(Fragment.fromArray(slice)));
    const next = new Map<Node, Part>();
    const output: string[] = [];
    // Partial preparation must not change the first edit's split points.
    const limit = this.hasSerialized ? BLOCKS_PER_PART * 1.5 : BLOCKS_PER_PART;
    let start = 0;
    const minimum = this.hasSerialized ? BLOCKS_PER_PART / 2 : BLOCKS_PER_PART;
    let end = minimum;
    while (start < blocks.length) {
      const last = blocks[end - 1]!;
      const size = end - start;
      const previous = this.parts.get(last);
      if (
        end < blocks.length &&
        ((!previous && size < limit) || !canEndPart(last, blocks[end]!))
      ) {
        end++;
        continue;
      }

      // A shared last block is only a hint. Check every node by identity.
      let part = previous;
      if (!part || !matches(part, blocks, start, size)) {
        const slice = blocks.slice(start, end);
        part = makePart(slice, literalMarkdown(slice, render) ?? render(slice));
      }
      if (
        end < blocks.length &&
        (!part.markdown.endsWith("\n") || part.markdown.endsWith("\n\n"))
      ) {
        this.clear();
        return stringify(doc);
      }
      next.set(last, part);
      output.push(part.markdown);
      start = end;
      // Jump over impossible split points, but always visit the final block.
      end = Math.min(start + minimum, blocks.length);
    }
    this.parts = next;
    this.hasSerialized = true;
    // Each non-final part already includes remark's single terminal newline.
    return output.join("\n");
  }
}
