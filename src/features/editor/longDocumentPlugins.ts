import { syncHeadingIdPlugin, syncListOrderPlugin } from "@milkdown/kit/preset/commonmark";
import { keepTableAlignPlugin } from "@milkdown/kit/preset/gfm";
import type { Node } from "@milkdown/kit/prose/model";
import { tableEditingKey } from "@milkdown/kit/prose/tables";
import { Plugin, TextSelection } from "@milkdown/kit/prose/state";

type Edit = "paragraph" | "cell" | "structural";

// Only descend through the single changed branch. A split, move, attribute
// change or multi-block edit must still run Milkdown's structural checks.
function classifyEdit(before: Node, after: Node): Edit {
  if (before === after) return "paragraph";
  if (!before.sameMarkup(after)) return "structural";
  if (before.isTextblock)
    return before.type.name === "paragraph" ? "paragraph" : "structural";
  if (before.childCount !== after.childCount) return "structural";
  const a = before.content.content;
  const b = after.content.content;
  let changed = -1;
  for (let i = 0; i < a.length; i++) {
    if (a[i] === b[i]) continue;
    if (changed !== -1) return "structural";
    changed = i;
  }
  const edit = changed === -1 ? "paragraph" : classifyEdit(a[changed]!, b[changed]!);
  return edit === "paragraph" && before.type.name === "table" ? "cell" : edit;
}

// The three plugins see the same immutable pair in a normal typing transaction.
// Key both sides weakly so neither an Undo branch nor the next edit is retained.
const edits = new WeakMap<Node, WeakMap<Node, Edit>>();

function paragraphEdit(before: Node, after: Node, outsideTable = false) {
  if (before === after) return true;
  const changes = edits.get(before);
  let edit = changes?.get(after);
  if (!edit) {
    edit = classifyEdit(before, after);
    if (changes) changes.set(after, edit);
    else edits.set(before, new WeakMap([[after, edit]]));
  }
  return edit === "paragraph" || (!outsideTable && edit === "cell");
}

export function longDocumentPlugin(plugin: Plugin): Plugin {
  const { view, appendTransaction } = plugin.spec;
  if (view && plugin === syncHeadingIdPlugin.plugin()) {
    return new Plugin({
      ...plugin.spec,
      view(editor) {
        const delegate = view(editor);
        let pending = editor.composing;
        return {
          ...delegate,
          update(next, previous) {
            if (next.state.doc === previous.doc) return;
            if (!pending && paragraphEdit(previous.doc, next.state.doc)) return;
            // The stock plugin defers heading changes during IME composition.
            pending = next.composing;
            delegate.update?.(next, previous);
          },
        };
      },
    });
  }
  if (appendTransaction && plugin.spec.key === tableEditingKey) {
    return new Plugin({
      ...plugin.spec,
      appendTransaction(transactions, previous, next) {
        // fixTables otherwise compares every top-level child. Only bypass it
        // for ordinary typing outside tables with no cell selection to normalize.
        const { selection } = next;
        if (
          previous.doc !== next.doc &&
          selection instanceof TextSelection &&
          selection.empty &&
          selection.$head.depth === 1 &&
          selection.$head.parent.type.name === "paragraph" &&
          paragraphEdit(previous.doc, next.doc, true)
        )
          return null;
        return appendTransaction.call(this, transactions, previous, next);
      },
    });
  }
  if (appendTransaction && plugin === keepTableAlignPlugin.plugin()) {
    return new Plugin({
      ...plugin.spec,
      appendTransaction(transactions, previous, next) {
        // No table can be affected by a single paragraph edit outside
        // one. Let GFM handle cell edits, column changes and all splits.
        if (paragraphEdit(previous.doc, next.doc, true)) return null;
        return appendTransaction.call(this, transactions, previous, next);
      },
    });
  }
  if (appendTransaction && plugin === syncListOrderPlugin.plugin()) {
    // A paste or command with metadata may skip normalization. Only skip
    // checks for descendants of a document the original plugin has seen.
    const checked = new WeakSet<Node>();
    return new Plugin({
      ...plugin.spec,
      appendTransaction(transactions, previous, next) {
        // Flat documents cannot contain a list. Avoid walking every text,
        // inline formula and image on the first keystroke in such a document.
        if (
          checked.has(previous.doc)
            ? paragraphEdit(previous.doc, next.doc)
            : next.doc.content.content.every((block) => block.isTextblock || block.isLeaf)
        ) {
          checked.add(next.doc);
          return null;
        }
        const result = appendTransaction.call(this, transactions, previous, next);
        if (!result && transactions.every((tr) => tr.isGeneric)) checked.add(next.doc);
        return result;
      },
    });
  }
  return plugin;
}
