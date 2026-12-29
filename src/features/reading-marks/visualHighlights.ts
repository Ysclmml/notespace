import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { Plugin, PluginKey } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet, type EditorView } from "@milkdown/kit/prose/view";
import { extractOutline } from "../workspace/outlineModel";
import { MAX_QUOTE, sectionMarks, type ReadingMark } from "./marks";

const views = new WeakMap<HTMLElement, EditorView>();
const key = new PluginKey<DecorationSet>("notespace-reading-marks");

export function readingHighlights() {
  return new Plugin<DecorationSet>({
    key,
    view(view) {
      views.set(view.dom, view);
      return {
        destroy: () => {
          views.delete(view.dom);
        },
      };
    },
    state: {
      init: () => DecorationSet.empty,
      apply(tr, decos) {
        return (
          (tr.getMeta(key) as DecorationSet | undefined) ?? decos.map(tr.mapping, tr.doc)
        );
      },
    },
    props: { decorations: (state) => key.getState(state) },
  });
}

// Rebuild these positions only when marks are painted, never on scroll or
// composition. Keep the stored offset as the link identity across unsaved edits.
export function highlightRanges(
  doc: ProseNode,
  marks: readonly ReadingMark[],
  markdown: string,
) {
  const groups = new Map<string, ReadingMark[]>();
  for (const mark of marks) {
    const s = mark.selection;
    if (!s || !s.quote || s.from < 0 || s.to <= s.from || s.to - s.from > MAX_QUOTE * 2)
      continue;
    const group = groups.get(mark.anchor) ?? [];
    group.push(mark);
    groups.set(mark.anchor, group);
  }
  const ranges: Decoration[] = [];
  if (!groups.size) return ranges;
  // Use the same source titles as selectedText, including links and inline
  // formatting that may not survive in the rendered heading text.
  const sections = sectionMarks("", extractOutline(markdown));
  const starts = [0];
  doc.forEach((node, pos) => {
    if (node.type.name === "heading") starts.push(pos);
  });
  const aligned = starts.length === sections.length + 1;
  function finish(start: number, end: number, section?: ReadingMark) {
    const group = groups.get(section?.anchor ?? "");
    if (!group || start === end) return;
    const unresolved: ReadingMark[] = [];
    function add(mark: ReadingMark, from: number, to: number) {
      ranges.push(
        Decoration.inline(
          from,
          to,
          {
            class: "reading-highlight",
            "data-reading-start": String(mark.selection!.from),
          },
          { mark },
        ),
      );
    }
    for (const mark of group) {
      if (!mark.anchor && mark.title !== (section?.title ?? "")) continue;
      const s = mark.selection!;
      if (
        s.from >= start &&
        s.from < end &&
        s.to <= doc.content.size &&
        doc.textBetween(s.from, s.to, "\n", "\ufffc") === s.quote
      )
        add(mark, s.from, s.to);
      else unresolved.push(mark);
    }
    if (!unresolved.length || !aligned || (section && !section.anchor)) return;

    // Flatten text and mark boundaries once for this section. A paragraph
    // break occupies one character here, but two or more positions in PM.
    const parts: { at: number; pos: number }[] = [];
    let text = "";
    doc.nodesBetween(start, end, (node, pos) => {
      if (!node.isTextblock) return;
      if (parts.length) text += "\n";
      parts.push({ at: text.length, pos: pos + 1 });
      text += node.textBetween(0, node.content.size, "\n", "\ufffc");
      return false;
    });
    function position(offset: number) {
      let i = parts.length - 1;
      while (i > 0 && parts[i]!.at > offset) i--;
      const block = parts[i]!;
      return block.pos + offset - block.at;
    }
    for (const mark of unresolved) {
      const { quote } = mark.selection!;
      const index = text.indexOf(quote);
      if (index < 0 || text.indexOf(quote, index + 1) >= 0) continue;
      const from = position(index),
        to = position(index + quote.length);
      if (to <= end && doc.textBetween(from, to, "\n", "\ufffc") === quote)
        add(mark, from, to);
    }
  }
  for (const [i, start] of starts.entries()) {
    finish(start, starts[i + 1] ?? doc.content.size, sections[i - 1]);
  }
  return ranges;
}
export function paintHighlights(
  view: EditorView,
  marks: readonly ReadingMark[] | undefined,
  markdown: string,
) {
  if (view.isDestroyed || (!marks?.length && !key.getState(view.state)?.find().length))
    return;
  const { doc, tr } = view.state;
  view.dispatch(
    tr
      .setMeta(key, DecorationSet.create(doc, highlightRanges(doc, marks ?? [], markdown)))
      .setMeta("addToHistory", false),
  );
}

export function selectedText(
  target: Element,
  path: string,
  text: string,
): ReadingMark | "tooLong" | null {
  if (target.closest("input,textarea,button,.cm-editor,img")) return null;
  const root = target.closest<HTMLElement>(".ProseMirror");
  const view = root && views.get(root);
  const sel = window.getSelection();
  if (!view || !sel || sel.isCollapsed || !sel.rangeCount || view.composing) return null;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return null;
  let from: number, to: number;
  try {
    from = view.posAtDOM(range.startContainer, range.startOffset);
    to = view.posAtDOM(range.endContainer, range.endOffset);
  } catch {
    return null;
  }
  if (from < 0 || from >= to || to > view.state.doc.content.size) return null;
  if (to - from > MAX_QUOTE * 2) return "tooLong";
  const quote = view.state.doc.textBetween(from, to, "\n", "\ufffc");
  if (!quote.trim() || quote.includes("\ufffc")) return null;
  if (quote.length > MAX_QUOTE) return "tooLong";
  // Remove the original entry even when its current range has been mapped
  // through a transaction or recovered from the saved quote.
  const painted = key
    .getState(view.state)
    ?.find(from, to)
    .find((d) => d.from === from && d.to === to);
  if (painted?.spec.mark?.selection?.quote === quote)
    return painted.spec.mark as ReadingMark;
  let index = -1;
  view.state.doc.forEach((node, pos) => {
    if (pos <= from && node.type.name === "heading") index++;
  });
  const section = sectionMarks(path, extractOutline(text))[index] ?? {
    path,
    title: "",
    anchor: "",
  };
  return { ...section, selection: { from, to, quote } };
}
