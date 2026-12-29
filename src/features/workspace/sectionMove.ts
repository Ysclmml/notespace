import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkMath from "remark-math";
import remarkGfm from "remark-gfm";
import { frontMatter } from "../editor/frontMatter";
import {
  extractOutline,
  markdownHeadingSlug,
  outlineTree,
  type OutlineItem,
} from "./outlineModel";

export function adjacentSection(
  items: readonly OutlineItem[],
  index: number,
  step: 1 | -1,
) {
  const item = items[index];
  if (!item) return;
  let next = index + step;
  while (items[next] && items[next]!.level > item.level) next += step;
  if (items[next]?.level !== item.level) return;
  const first = Math.min(index, next),
    second = Math.max(index, next);
  let end = second + 1;
  while (items[end] && items[end]!.level > item.level) end++;
  return { first, second, end };
}

const parser = unified().use(remarkParse).use(remarkGfm).use(remarkMath);
export type MoveError = "boundary" | "definition" | "duplicate" | "editor";

function check(text: string, items: readonly OutlineItem[], start: number, stop: number) {
  const skip = frontMatter(text).length;
  const nodes = parser.parse(text.slice(skip)).children;
  const headings = nodes.filter((node) => node.type === "heading");
  if (
    headings.length !== items.length ||
    headings.some(
      (h, i) =>
        h.position?.start.offset !== items[i]!.from - skip || h.depth !== items[i]!.level,
    )
  )
    return "boundary";
  // Definitions outside the reordered span stay at the same offsets. Never
  // change which duplicate definition wins, or relocate a footnote block.
  const overlaps = (node: (typeof nodes)[number]): boolean => {
    if (
      node.position &&
      (node.position.start.offset! + skip >= stop ||
        node.position.end.offset! + skip <= start)
    )
      return false;
    if (node.type === "definition" || node.type === "footnoteDefinition") return true;
    return "children" in node && node.children.some(overlaps);
  };
  if (nodes.some(overlaps)) return "definition";
}

function subtreeEnd(items: readonly OutlineItem[], at: number) {
  let end = at + 1;
  while (items[end] && items[end]!.level > items[at]!.level) end++;
  return end;
}

// The two contiguous slices may include intervening headings. The moved
// subtree alone may change parent. Do not let an intervening parent acquire
// unrelated children, even when the author skips a heading level.
export function planSectionMove(text: string, index: number, to: number, below: boolean) {
  const items = extractOutline(text);
  const item = items[index];
  if (!item || index === to || items[to]?.level !== item.level) return "boundary";
  const sourceEnd = subtreeEnd(items, index);
  const destination = below ? subtreeEnd(items, to) : to;
  if (destination >= index && destination <= sourceEnd) return "boundary";
  const first = Math.min(index, destination);
  const second = destination < index ? index : sourceEnd;
  const end = Math.max(sourceEnd, destination);
  const mapIndex = (i: number) =>
    i < first || i >= end ? i : i < second ? i + end - second : i - second + first;
  const parents = outlineTree(items, "", new Set()).parents;
  const ordered = items.slice();
  items.forEach((h, i) => (ordered[mapIndex(i)] = h));
  const movedParents = outlineTree(ordered, "", new Set()).parents;
  if (
    parents.some(
      (parent, i) =>
        movedParents[mapIndex(i)] !== mapIndex(i === index ? parents[to]! : parent),
    )
  )
    return "boundary";
  const left = new Set(items.slice(first, second).map((h) => markdownHeadingSlug(h.title)));
  if (items.slice(second, end).some((h) => left.has(markdownHeadingSlug(h.title))))
    return "duplicate";
  const start = items[first]!.from,
    mid = items[second]!.from,
    stop = items[end]?.from ?? text.length;
  const issue = check(text, items, start, stop);
  if (issue) return issue;
  const split = (s: string) => s.replace(/(?:\r?\n)+$/u, "");
  const a = split(text.slice(start, mid)),
    b = split(text.slice(mid, stop));
  const gap = text.slice(start + a.length, mid);
  const insert = b + gap + a + text.slice(mid + b.length, stop);
  const after = text.slice(0, start) + insert + text.slice(stop);
  const next = extractOutline(after);
  if (
    frontMatter(after) !== frontMatter(text) ||
    next.length !== ordered.length ||
    next.some((h, i) => h.level !== ordered[i]!.level || h.title !== ordered[i]!.title) ||
    check(after, next, start, stop)
  )
    return "boundary";
  return {
    text,
    after,
    items,
    first,
    second,
    end,
    start,
    mid,
    stop,
    insert,
    index,
    to,
    below,
    mapIndex,
    crosses: (from: number, to: number) =>
      [start, mid, stop].some((boundary) => from < boundary && to >= boundary),
    position: (p: number) =>
      p < start || p >= stop
        ? p
        : p < mid
          ? start + b.length + gap.length + Math.min(a.length, p - start)
          : start + Math.min(b.length, p - mid),
  } as const;
}

export function sectionMove(text: string, index: number, step: 1 | -1) {
  const pair = adjacentSection(extractOutline(text), index, step);
  if (!pair) return;
  const plan = planSectionMove(
    text,
    index,
    step === 1 ? pair.second : pair.first,
    step === 1,
  );
  if (typeof plan !== "string") return plan;
}

export type SectionMove = NonNullable<ReturnType<typeof sectionMove>>;
const handlers = new WeakMap<Element, (move: SectionMove) => boolean>();
export function installSectionMove(el: Element, apply: (move: SectionMove) => boolean) {
  handlers.set(el, apply);
  return () => handlers.delete(el);
}
export function applySectionMove(
  host: Element,
  mode: "source" | "visual",
  move: SectionMove,
) {
  const el = host.querySelector(
    mode === "visual" ? ".visual-markdown-editor" : ".markdown-editor__source-host",
  );
  return !!el && !!handlers.get(el)?.(move);
}
