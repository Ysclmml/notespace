import { history, redo, undo } from "@milkdown/kit/prose/history";
import { Schema } from "@milkdown/kit/prose/model";
import { EditorState, TextSelection } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet, EditorView } from "@milkdown/kit/prose/view";
import { expect, it, vi } from "vitest";

it("rejects length changes without walking the prefix and still compares same-sized edits", () => {
  const schema = new Schema({
    nodes: { doc: { content: "paragraph+" }, paragraph: { content: "text*" }, text: {} },
  });
  const paragraph = (text: string) => schema.node("paragraph", null, schema.text(text));
  const prefix = paragraph("原文");
  const eq = vi.spyOn(prefix, "eq");
  const doc = (first: typeof prefix, last: string) =>
    schema.node("doc", null, [first, paragraph(last)]);
  const initial = doc(prefix, "结论");
  expect(initial.eq(doc(prefix, "结论甲"))).toBe(false);
  expect(eq).not.toHaveBeenCalled();
  expect(initial.eq(doc(prefix, "定论"))).toBe(false);
  expect(initial.eq(doc(paragraph("原文"), "结论"))).toBe(true);
  expect(initial.eq(doc(paragraph("改写"), "结论"))).toBe(false);
});

it("reconciles a long note after inline, multi-block and decorated edits", () => {
  const schema = new Schema({
    nodes: {
      doc: { content: "paragraph+" },
      paragraph: { content: "text*", toDOM: () => ["p", 0] },
      text: {},
    },
  });
  const block = schema.node("paragraph", null, schema.text("内容"));
  const doc = schema.node("doc", null, Array(1100).fill(block));
  const pos = 500 * block.nodeSize + 3;
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, pos) });
  const view = new EditorView(document.body, {
    state,
    attributes: { "data-notespace-selection": "dom" },
  });
  try {
    const adjacent = view.dom.children[501]!;
    view.dispatch(view.state.tr.insertText("甲"));
    expect(view.dom.children[500]?.textContent).toBe("内容甲");
    expect(view.dom.children[501]).toBe(adjacent);
    expect(view.state.selection.head).toBe(pos + 1);
    view.dispatch(view.state.tr.insertText("乙").insertText("新", 1));
    expect(view.dom.firstChild?.textContent).toBe("新内容");
    expect(view.dom.children[500]?.textContent).toBe("内容甲乙");
    view.setProps({
      decorations: ({ doc }) =>
        DecorationSet.create(doc, [Decoration.inline(1, 2, { class: "hit" })]),
    });
    view.dispatch(view.state.tr.insertText("丙"));
    expect(view.dom.querySelector(".hit")?.textContent).toBe("新");
    view.setProps({ decorations: undefined });
    view.dispatch(view.state.tr.split(view.state.selection.head));
    expect(view.dom.querySelector(".hit")).toBeNull();
    expect(view.dom.children).toHaveLength(1101);
    expect(view.dom.children[500]?.textContent).toBe("内容甲乙丙");
    expect(view.dom.children[502]).toBe(adjacent);
  } finally {
    view.destroy();
  }
});

it("resolves both sides of every boundary in uneven long fragments", () => {
  const schema = new Schema({
    nodes: { doc: { content: "paragraph+" }, paragraph: { content: "text*" }, text: {} },
  });
  const blocks = Array.from({ length: 1011 }, (_, index) =>
    schema.node(
      "paragraph",
      null,
      index % 7 ? schema.text("文🖊".repeat(1 + (index % 5))) : undefined,
    ),
  );
  const doc = schema.node("doc", null, blocks);
  let start = 0;
  blocks.forEach((block, index) => {
    expect(doc.resolve(start).index(0)).toBe(index);
    expect(doc.nodeAt(start)).toBe(block);
    const end = start + block.nodeSize - 1;
    const point = doc.resolve(end);
    expect(point.parent).toBe(block);
    expect(point.before(1)).toBe(start);
    expect(point.parentOffset).toBe(block.content.size);
    start = end + 1;
  });
  expect(doc.resolve(start).index(0)).toBe(blocks.length);
  expect(() => doc.resolve(start + 1)).toThrow(RangeError);
});

it("maps the last paragraph through DOM input, earlier changes, undo and widgets", async () => {
  const schema = new Schema({
    nodes: {
      doc: { content: "paragraph+" },
      paragraph: { content: "text*", toDOM: () => ["p", 0], parseDOM: [{ tag: "p" }] },
      text: {},
    },
  });
  const blocks = Array.from({ length: 1105 }, (_, i) =>
    schema.node("paragraph", null, schema.text("第" + i + "段")),
  );
  const doc = schema.node("doc", null, blocks);
  const view = new EditorView(document.body, {
    state: EditorState.create({ doc, plugins: [history()] }),
    attributes: { "data-notespace-selection": "dom" },
  });
  const lastText = () => view.dom.lastElementChild!.firstChild as Text;
  const checkPosition = () => {
    const end = view.state.doc.content.size - 1;
    const offset = lastText().length;
    expect(view.posAtDOM(lastText(), offset)).toBe(end);
    expect(view.domAtPos(end, -1).node).toBe(lastText());
    expect(view.domAtPos(end, -1).offset).toBe(offset);
    return end;
  };
  try {
    const end = checkPosition();
    view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, end)));
    view.dispatch(view.state.tr.insertText("甲"));
    expect(checkPosition()).toBe(end + 1);
    view.dispatch(view.state.tr.insertText("前缀", 1));
    expect(checkPosition()).toBe(end + 3);
    expect(undo(view.state, view.dispatch)).toBe(true);
    expect(checkPosition()).toBe(end + 1);
    expect(redo(view.state, view.dispatch)).toBe(true);
    expect(checkPosition()).toBe(end + 3);
    lastText().appendData("乙");
    await Promise.resolve();
    expect(view.state.doc.lastChild?.textContent).toBe("第1104段甲乙");
    expect(checkPosition()).toBe(end + 4);
    const beforeLast = view.state.doc.content.size - view.state.doc.lastChild!.nodeSize;
    view.setProps({
      decorations: ({ doc }) =>
        DecorationSet.create(doc, [
          Decoration.widget(beforeLast, document.createElement("i")),
        ]),
    });
    const widget = view.dom.querySelector("i")!;
    const boundary = view.domAtPos(beforeLast);
    expect(boundary.node.childNodes[boundary.offset]).toBe(widget);
    expect(view.posAtDOM(view.dom, boundary.offset + 1)).toBe(beforeLast);
    expect(checkPosition()).toBe(end + 4);
    view.setProps({ decorations: undefined });
    view.dispatch(view.state.tr.delete(0, blocks[0]!.nodeSize + 2));
    expect(checkPosition()).toBe(end + 2 - blocks[0]!.nodeSize);
    const { doc: current } = view.state;
    view.dispatch(
      view.state.tr.setSelection(
        TextSelection.create(current, current.content.size - 1, 1),
      ),
    );
    expect(view.state.selection.$anchor.parent).toBe(current.lastChild);
    expect(view.state.selection.$head.parent).toBe(current.firstChild);
  } finally {
    view.destroy();
  }
});
