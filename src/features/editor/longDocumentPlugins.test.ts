import { Schema } from "@milkdown/kit/prose/model";
import { EditorState, Plugin } from "@milkdown/kit/prose/state";
import { tableEditingKey } from "@milkdown/kit/prose/tables";
import { expect, it, vi } from "vitest";
import { longDocumentPlugin } from "./longDocumentPlugins";

it("skips table repair on simple top-level typing, but still delegates splits and table edits", () => {
  const schema = new Schema({
    nodes: {
      doc: { content: "block+" },
      paragraph: { group: "block", content: "text*" },
      table: { group: "block", content: "paragraph+" },
      text: {},
    },
  });
  const appendTransaction = vi.fn(() => null);
  const plugin = longDocumentPlugin(
    new Plugin({ key: tableEditingKey, appendTransaction }),
  );
  const para = schema.node("paragraph", null, schema.text("abcd"));
  const doc = schema.node("doc", null, [para, schema.node("table", null, [para])]);
  const state = EditorState.create({ schema, doc, plugins: [plugin] });
  state.apply(state.tr.insertText("字"));
  expect(appendTransaction).not.toHaveBeenCalled();
  state.apply(state.tr.split(2));
  expect(appendTransaction).toHaveBeenCalledTimes(1);
  state.apply(state.tr.insertText("格", para.nodeSize + 2));
  expect(appendTransaction).toHaveBeenCalledTimes(2);
});
