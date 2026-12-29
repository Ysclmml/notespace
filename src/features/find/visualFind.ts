import { EditorView as CodeMirrorView } from "@codemirror/view";
import type { Node } from "@milkdown/kit/prose/model";
import { closeHistory } from "@milkdown/kit/prose/history";
import { Plugin, PluginKey } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet, type EditorView } from "@milkdown/kit/prose/view";

import { codeFindDecorations, setCodeFindMatches } from "./codeMirrorFind";
import {
  findExpression,
  replacementIsSafe,
  type FindOptions,
  type FindMatch,
  type PageFindTarget,
} from "./pageFind";

const visualFindKey = new PluginKey<DecorationSet>("notespace-page-find");

export function visualFindPlugin() {
  return new Plugin<DecorationSet>({
    key: visualFindKey,
    state: {
      init: () => DecorationSet.empty,
      apply(transaction, decorations) {
        const matches = transaction.getMeta(visualFindKey) as DecorationSet | undefined;
        return matches ?? decorations.map(transaction.mapping, transaction.doc);
      },
    },
    props: { decorations: (state) => visualFindKey.getState(state) },
  });
}

/** Search rendered text, joining inline marks but not unrelated paragraphs/UI. */
export function findVisualMatches(
  document: Node,
  query: string,
  options?: FindOptions,
): FindMatch[] {
  const matches: FindMatch[] = [];
  if (!query) return matches;
  const expression = findExpression(query, options);
  document.descendants((node, position) => {
    if (!node.isTextblock) return true;
    if (options?.skipCode && node.type.name === "code_block") return false;
    const text = node.textBetween(0, node.content.size, "\n", "\ufffc");
    expression.lastIndex = 0;
    for (let match = expression.exec(text); match; match = expression.exec(text)) {
      const from = position + 1 + match.index;
      matches.push({ from, to: from + match[0].length });
    }
    return false;
  });
  return matches;
}

/** Preserve PM offsets while replacing structural positions with separators. */
function textAtVisualPositions(document: Node): string {
  const fragments: string[] = [];
  let offset = 0;
  document.descendants((node, position) => {
    if (!node.isText && !node.isLeaf) return true;
    fragments.push("\n".repeat(position - offset), node.text ?? "\ufffc");
    offset = position + node.nodeSize;
    return false;
  });
  return fragments.join("");
}

// Read-only changes can recreate a target without recreating its editor.
const markedCode = new WeakMap<EditorView, Set<CodeMirrorView>>();

export function visualFindTarget(
  view: EditorView,
  scroller: HTMLElement,
  isComposing: () => boolean = () => false,
): PageFindTarget {
  return {
    canSkipCode: true,
    selection: () => view.state.selection,
    version: () => view.state.doc,
    preview: ({ from, to }) => {
      const p = view.state.doc.resolve(from);
      const read = (a: number, b: number) => view.state.doc.textBetween(a, b, " ", "…");
      return {
        before: read(Math.max(p.start(), from - 24), from),
        hit: read(from, Math.min(to, from + 64)),
        after: read(to, Math.min(to + 24, p.end())),
      };
    },
    matches: (query, options) => findVisualMatches(view.state.doc, query, options),
    highlight(matches, current, reveal) {
      view.dispatch(
        view.state.tr
          .setMeta(
            visualFindKey,
            DecorationSet.create(
              view.state.doc,
              matches.map(({ from, to }, index) =>
                Decoration.inline(from, to, {
                  class:
                    index === current
                      ? "page-find-match page-find-match--current"
                      : "page-find-match",
                }),
              ),
            ),
          )
          .setMeta("addToHistory", false),
      );
      const active = matches[current];
      let activeCode: HTMLElement | null = null;
      const next = new Set<CodeMirrorView>();
      let cursor = 0;
      // Skip nodeDOM lookups on unrelated off-screen fences.
      if (matches.length)
        view.state.doc.descendants((node, position) => {
          if (cursor >= matches.length) return false;
          if (node.type.name !== "code_block") return !node.isTextblock;
          const start = position + 1;
          // Matches and code blocks are both in document order.
          while (cursor < matches.length && matches[cursor]!.from < start) cursor++;
          const first = cursor;
          while (
            cursor < matches.length &&
            matches[cursor]!.to <= start + node.content.size
          )
            cursor++;
          if (cursor === first) return false;
          const block = view.nodeDOM(position);
          if (!(block instanceof HTMLElement)) return false;
          const local = matches.slice(first, cursor);
          const index = active ? local.indexOf(active) : -1;
          if (index >= 0) {
            activeCode = block;
            if (reveal && block.querySelector(".codemirror-host.hidden")) {
              // Preview-only Mermaid is view state. Expose its matching source
              // through Crepe's own toggle; do not rewrite the code node.
              block.querySelector<HTMLButtonElement>(".preview-toggle-button")?.click();
            }
          }
          const element = block.querySelector<HTMLElement>(".cm-editor");
          const code = element ? CodeMirrorView.findFromDOM(element) : null;
          if (!code || !code.state.field(codeFindDecorations, false)) return false;
          next.add(code);
          code.dispatch({
            effects: [
              setCodeFindMatches.of({
                matches: local.map(({ from, to }) => ({
                  from: from - start,
                  to: to - start,
                })),
                current: index,
              }),
              ...(reveal && active && index >= 0
                ? [CodeMirrorView.scrollIntoView(active.from - start, { y: "center" })]
                : []),
            ],
          });
          return false;
        });
      for (const code of markedCode.get(view) ?? []) {
        if (!next.has(code) && code.dom.isConnected)
          code.dispatch({ effects: setCodeFindMatches.of({ matches: [], current: -1 }) });
      }
      markedCode.set(view, next);
      if (!reveal || !active) return;
      try {
        const rect = activeCode
          ? (activeCode as HTMLElement).getBoundingClientRect()
          : view.coordsAtPos(active.from);
        scroller.scrollTop = Math.max(
          0,
          scroller.scrollTop +
            rect.top -
            scroller.getBoundingClientRect().top -
            scroller.clientHeight / 2,
        );
      } catch {
        // A just-replaced node may not have a measured rectangle until the next frame.
      }
    },
    focus() {
      // WebKit may reveal the old caret during focus even with preventScroll.
      // Preserve the location reached while searching, not the one at open.
      const { scrollTop, scrollLeft } = scroller;
      view.focus();
      if (scroller.scrollTop !== scrollTop) scroller.scrollTop = scrollTop;
      if (scroller.scrollLeft !== scrollLeft) scroller.scrollLeft = scrollLeft;
    },
    replace(matches, replacement) {
      if (!view.editable) return "readonly";
      if (view.composing || isComposing()) return "composing";
      const text = textAtVisualPositions(view.state.doc);
      if (!replacementIsSafe(text, matches, replacement)) return "blocked";
      let transaction = closeHistory(view.state.tr);
      for (const { from, to } of [...matches].reverse()) {
        transaction = transaction.insertText(replacement, from, to);
      }
      if (!transaction.doc.eq(view.state.doc)) {
        view.dispatch(transaction);
        view.dispatch(closeHistory(view.state.tr).setMeta("addToHistory", false));
      }
      return "replaced";
    },
  };
}
