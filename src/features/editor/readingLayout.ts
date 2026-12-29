import type { Node } from "@milkdown/kit/prose/model";
import { Plugin, PluginKey, type Transaction } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet } from "@milkdown/kit/prose/view";

const layout = new PluginKey<DecorationSet>("readingLayout");

function isLinkRow(node: Node) {
  if (node.content.size > 512) return false;
  let count = 0;
  let previous;
  for (let i = 0; i < node.childCount; i++) {
    const part = node.child(i);
    if (!part.isText) return false;
    const link = part.marks.find((mark) => mark.type.name === "link");
    if (link) {
      if (!previous || !link.eq(previous)) count++;
    } else if (!/^[\s/·•|｜、›→—]+$/u.test(part.text!)) return false;
    previous = link;
  }
  return count >= 2;
}

function isFigure(node: Node | null) {
  return (
    node?.type.name === "paragraph" &&
    node.childCount === 1 &&
    node.firstChild?.type.name === "image" &&
    !node.firstChild.marks.length
  );
}

function isCaption(node: Node | null) {
  return (
    node?.type.name === "paragraph" &&
    node.content.size <= 160 &&
    /^(?:图\s*\d+(?:[.．-]\d+)*|fig(?:ure)?\.?\s*\d+)(?=[\s:：.、-])/iu.test(
      node.firstChild?.text ?? "",
    )
  );
}

function collect(doc: Node, start: number, end: number, pos: number) {
  const decorations: Decoration[] = [];
  for (let i = start; i < end; i++) {
    const node = doc.child(i);
    const next = pos + node.nodeSize;
    if (node.type.name === "paragraph") {
      const prev = doc.maybeChild(i - 1);
      let role;
      if (prev?.type.name === "heading" && prev.attrs.level === 1 && isLinkRow(node)) {
        role = "prose-links";
      } else if (isFigure(prev) && isCaption(node)) {
        role = "prose-caption";
      } else if (isFigure(node) && isCaption(doc.maybeChild(i + 1))) {
        role = "prose-figure";
      }
      if (role) decorations.push(Decoration.node(pos, next, { class: role }));
    }
    pos = next;
  }
  return { decorations, pos };
}

function update(tr: Transaction, previous: DecorationSet) {
  if (!tr.docChanged) return previous;
  const { doc } = tr;
  // Mark changes (including adding/removing a link) have empty step maps.
  let from = Infinity;
  let to = -1;
  tr.steps.forEach((step, index) => {
    const map = tr.mapping.maps[index]!;
    if (to >= 0) {
      from = map.map(from, -1);
      to = map.map(to, 1);
    }
    map.forEach((_a, _b, left, right) => {
      from = Math.min(from, left);
      to = Math.max(to, right);
    });
    if (
      "from" in step &&
      "to" in step &&
      typeof step.from === "number" &&
      typeof step.to === "number"
    ) {
      from = Math.min(from, map.map(step.from, -1));
      to = Math.max(to, map.map(step.to, 1));
    }
  });
  const mapped = previous.map(tr.mapping, doc);
  if (to < 0) return mapped;
  const left = doc.resolve(from);
  const index = left.index(0);
  const start = Math.max(0, index - 1);
  const end = Math.min(doc.childCount, doc.resolve(to).index(0) + 2);
  const pos =
    (left.depth ? left.before(1) : from) - (index > start ? doc.child(start).nodeSize : 0);
  const fresh = collect(doc, start, end, pos);
  const stale = mapped
    .find(pos, fresh.pos)
    .filter((d) => d.from >= pos && d.to <= fresh.pos);
  if (!stale.length && !fresh.decorations.length) return mapped;
  return mapped.remove(stale).add(doc, fresh.decorations);
}

export function readingLayout() {
  return new Plugin<DecorationSet>({
    key: layout,
    state: {
      init: (_, { doc }) =>
        DecorationSet.create(doc, collect(doc, 0, doc.childCount, 0).decorations),
      apply: update,
    },
    props: { decorations: (state) => layout.getState(state) },
  });
}
