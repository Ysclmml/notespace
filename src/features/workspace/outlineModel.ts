import { frontMatter } from "../editor/frontMatter";

export interface OutlineItem {
  readonly from: number;
  readonly level: number;
  readonly title: string;
  readonly line: number;
}

// Neither version of the edited line may open/close a block or participate
// in a Setext heading. Inline emphasis and links can start a prose line.
// A changed line length invalidates offsets, but not labels or line numbers.
function proseEdit(before: string, markdown: string): boolean {
  if (before.length < 16_384) return false;
  // The first visual edit can normalise the entire file. Compare whole
  // spans natively, then scan just the last partial span in JavaScript.
  const limit = Math.min(before.length, markdown.length);
  let pos = 0;
  const span = 4096;
  while (pos + span <= limit && markdown.startsWith(before.slice(pos, pos + span), pos))
    pos += span;
  while (pos < limit && before.charCodeAt(pos) === markdown.charCodeAt(pos)) pos++;
  const start = before.lastIndexOf("\n", pos - 1) + 1;
  const newline = before.indexOf("\n", pos);
  const end = newline < 0 ? before.length : newline;
  const delta = markdown.length - before.length;
  if (
    end === start ||
    end + delta <= start ||
    !/[\p{L}\p{N}*_[!]/u.test(before[start]!) ||
    !/[\p{L}\p{N}*_[!]/u.test(markdown[start]!) ||
    end + delta < pos ||
    (newline >= 0 &&
      (markdown[end + delta] !== "\n" || /[= -]/u.test(before[end + 1] ?? ""))) ||
    markdown.slice(pos, end + delta).includes("\n") ||
    !markdown.endsWith(before.slice(end)) ||
    frontMatter(before) !== frontMatter(markdown)
  )
    return false;
  return true;
}

// Rows and follow only consume title, level and line. Resolve exact offsets
// on explicit navigation/copy instead of cloning all following headings on
// every keystroke. Never retain the chain of previous documents.
export function projectOutline(
  markdown: string,
  previous?: { markdown: string; rows: readonly OutlineItem[] },
) {
  const reuse = previous && proseEdit(previous.markdown, markdown);
  const rows = reuse ? previous.rows : extractOutline(markdown);
  return { markdown, rows, resolve: () => (reuse ? extractOutline(markdown) : rows) };
}

export function extractOutline(markdown: string): OutlineItem[] {
  const items: OutlineItem[] = [];
  let fence: string | null = null;
  let mathEnd: string | null = null;
  let from = 0;
  const skip = frontMatter(markdown).length;
  let paragraph: OutlineItem | undefined;

  // Avoid splitting a long document into thousands of strings per IME update.
  // Plain prose can contribute only when the following line could be Setext.
  for (let index = 0; from < markdown.length; index++) {
    const start = from;
    const newline = markdown.indexOf("\n", start);
    const end = newline < 0 ? markdown.length : newline;
    from = end + 1;
    if (start < skip) continue;
    const prev = paragraph;
    paragraph = undefined;
    if (start === end) continue;
    const first = markdown[start]!;
    const next = markdown[from];
    const mayUnderline = next === "=" || next === "-" || next === " ";
    const mayFence = first === "`" || first === "~" || first === " ";
    const mayOpen = first === "#" || first === "$" || first === "\\";
    if (!mayFence && !mathEnd && !mayOpen && !prev && !mayUnderline) continue;
    const line = markdown.slice(start, end);
    if (mathEnd) {
      if (line.trim() === mathEnd) mathEnd = null;
      continue;
    }
    // Ignore ordinary lines inside fences without allocating a match.
    const marker = mayFence ? line.match(/^ {0,3}(`{3,}|~{3,})/u)?.[1] : undefined;
    if (fence) {
      if (marker?.startsWith(fence) && line.trim() === marker) fence = null;
      continue;
    }
    if (marker) {
      fence = marker;
      continue;
    }
    if (
      (first === "$" || first === "\\" || first === " ") &&
      /^ {0,3}(?:\$\$|\\\[)\s*$/u.test(line)
    ) {
      mathEnd = line.trim() === "$$" ? "$$" : "\\]";
      continue;
    }
    if (first === "|") continue;
    const heading =
      first === "#" || first === " " ? line.match(/^ {0,3}(#{1,6})[ \t]+(.+?)\s*$/u) : null;
    if (heading) {
      items.push({
        from: start,
        level: heading[1]?.length ?? 1,
        title: (heading[2] ?? "").replace(/[ \t]+#+$/u, ""),
        line: index + 1,
      });
    } else if (prev && /^ {0,3}(?:=+|-+)[ \t]*\r?$/u.test(line)) {
      items.push({ ...prev, level: line.trim()[0] === "=" ? 1 : 2 });
    } else if (
      mayUnderline &&
      line.trim() &&
      !/^(?: {4}|\t| {0,3}(?:>|(?:[-*+]|\d+[.)])\s|[-*_=]+[ \t]*\r?$|\||<|#{1,6}\s*$))/u.test(
        line,
      )
    ) {
      paragraph = { line: index + 1, from: start, level: 2, title: line.trim() };
    }
  }

  return items;
}

// Slice the same source used for navigation, including child headings, formulas
// and code fences. No HTML round trip, document write or background extraction.
export function markdownSection(
  markdown: string,
  items: readonly OutlineItem[],
  index: number,
): string {
  const start = items[index];
  if (!start) return "";
  for (let i = index + 1; i < items.length; i++) {
    const next = items[i]!;
    if (next.level <= start.level) return markdown.slice(start.from, next.from);
  }
  return markdown.slice(start.from);
}

export function outlineTree(
  items: readonly OutlineItem[],
  query: string,
  folded: ReadonlySet<number>,
  maxDepth = 4,
) {
  const parents: number[] = [],
    stack: number[] = [];
  const branches = new Set<number>();
  const visible = new Set<number>();
  const directMatches = new Set<number>();
  const needle = query.trim().toLocaleLowerCase();
  for (const [i, item] of items.entries()) {
    while (stack.length && items[stack.at(-1)!]!.level >= item.level) stack.pop();
    const parent = stack.at(-1) ?? -1;
    parents.push(parent);
    // Keep source indices and ancestry intact for following, copying and moving.
    if (!needle && item.level > maxDepth) {
      stack.push(i);
      continue;
    }
    if (!needle && parent >= 0) branches.add(parent);
    if (needle) {
      if (item.title.toLocaleLowerCase().includes(needle)) {
        directMatches.add(i);
        for (const ancestor of stack) {
          branches.add(ancestor);
          visible.add(ancestor);
        }
        visible.add(i);
      }
    } else if (parent < 0 || (visible.has(parent) && !folded.has(parent))) visible.add(i);
    stack.push(i);
  }
  return { parents, branches, visible, directMatches };
}

export function markdownHeadingSlug(title: string): string {
  return title
    .trim()
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, "")
    .replace(/\s+/gu, "-")
    .replace(/-+/gu, "-");
}

export function findMarkdownAnchorPosition(
  markdown: string,
  anchor: string | undefined,
): number | null {
  if (!anchor) return null;
  let decoded = anchor.replace(/^#/u, "");
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    // Keep the literal fragment when it is not valid percent encoding.
  }
  const wanted = markdownHeadingSlug(decoded);
  const matches = new Map<string, number>();
  for (const item of extractOutline(markdown)) {
    const base = markdownHeadingSlug(item.title);
    const duplicate = matches.get(base) ?? 0;
    matches.set(base, duplicate + 1);
    const slug = duplicate === 0 ? base : `${base}-${duplicate}`;
    if (slug === wanted || item.title === decoded) return item.from;
  }
  return null;
}
