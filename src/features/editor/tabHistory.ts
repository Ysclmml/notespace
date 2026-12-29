import type { ReferenceIndex } from "./referenceSpelling";
import { historyField, redoDepth, undoDepth } from "@codemirror/commands";
import {
  EditorSelection,
  EditorState,
  type SelectionRange,
  type EditorStateConfig,
} from "@codemirror/state";
import {
  history,
  redoDepth as visualRedoDepth,
  undoDepth as visualUndoDepth,
} from "@milkdown/kit/prose/history";
import { Plugin, type EditorState as VisualState } from "@milkdown/kit/prose/state";
import type { DefaultValue } from "@milkdown/kit/core";
import type { MathSizes } from "./inlineMathView";
import type { AppState } from "../../app/state";

type Surface = "visual" | "source";
interface Snapshot {
  text: string;
  weight: number;
  // Exact spelling before the first edit, only when serialization normalizes it.
  original?: Original;
  data: unknown;
}
interface Original {
  text: string;
  canonical: string;
  reordered?: { text: string; canonical: string }[];
}
interface Owner {
  tab: string;
  editorKey: number;
}
export interface HistorySlot extends Owner {
  cache: TabHistoryCache;
}

// Only suspended history snapshots live here. No EditorView, document nodes, plugins or
// subscriptions survive unmount. Renaming keeps editorKey, reopening replaces it.
export class TabHistoryCache {
  private entries = new Map<string, Snapshot & Owner>();
  private weight = 0;
  constructor(
    private capacity = 40,
    private budget = 32_000_000,
  ) {}
  forTab(tab: string, editorKey: number): HistorySlot {
    return { tab, editorKey, cache: this };
  }
  private remove(key: string) {
    const old = this.entries.get(key);
    if (old) this.weight -= old.weight;
    this.entries.delete(key);
  }
  read(owner: Owner, surface: Surface, text: string) {
    const key = owner.tab + ":" + surface;
    const entry = this.entries.get(key);
    if (entry?.editorKey !== owner.editorKey || entry.text !== text) return;
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry;
  }
  save(
    { tab, editorKey }: Owner,
    surface: Surface,
    text: string,
    data: unknown,
    bytes: number,
    original?: Original,
  ) {
    const key = tab + ":" + surface;
    this.remove(key);
    const weight =
      bytes +
      2 *
        (text.length +
          (original ? original.text.length + original.canonical.length : 0) +
          (original?.reordered?.reduce(
            (size, e) => size + e.text.length + e.canonical.length,
            0,
          ) ?? 0));
    if (weight > this.budget) return;
    while (this.entries.size >= this.capacity || this.weight + weight > this.budget) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) return;
      this.remove(oldest);
    }
    this.entries.set(key, { tab, editorKey, text, data, weight, original });
    this.weight += weight;
  }
  retain(state: Pick<AppState, "tabs" | "sessions">) {
    for (const [key, entry] of this.entries) {
      const tab = state.tabs[entry.tab];
      const session = tab && state.sessions[tab.current.documentId];
      if (session?.editorKey !== entry.editorKey || session.text !== entry.text)
        this.remove(key);
    }
  }
}

// A stable round trip matters for CRLF, front matter and Markdown that the
// visual serializer would otherwise normalize even after a complete undo.
export class OriginalSpelling {
  constructor(public original?: Original) {}
  reset(text: string, canonical: string) {
    this.original = text === canonical ? undefined : { text, canonical };
  }
  rememberOrder(text: string, canonical: string) {
    if (text === canonical || this.restore(canonical) === text) return;
    const entry = { text, canonical };
    if (!this.original) this.original = entry;
    else
      this.original = {
        ...this.original,
        reordered: [entry, ...(this.original.reordered ?? [])].slice(0, 4),
      };
  }
  restore(value: string) {
    return value === this.original?.canonical
      ? this.original.text
      : (this.original?.reordered?.find((entry) => entry.canonical === value)?.text ??
          value);
  }
}

export function normalizedSource(text: string) {
  return text.includes("\r") ? text.replace(/\r\n?/gu, "\n") : text;
}

const fields = { history: historyField };
export function sourceHistory(slot: HistorySlot | undefined, text: string) {
  const hit = slot?.cache.read(slot, "source", text);
  const spelling = new OriginalSpelling(hit?.original);
  if (!hit) spelling.reset(text, normalizedSource(text));
  return {
    spelling,
    create(config: EditorStateConfig & { selection: SelectionRange }) {
      if (!hit) return EditorState.create(config);
      return EditorState.fromJSON(
        {
          doc: text,
          selection: EditorSelection.single(
            config.selection.anchor,
            config.selection.head,
          ).toJSON(),
          history: hit.data,
        },
        config,
        fields,
      );
    },
    remember(state: EditorState) {
      if (!slot || !(undoDepth(state) || redoDepth(state))) return;
      const json = state.toJSON(fields);
      slot.cache.save(
        slot,
        "source",
        spelling.restore(json.doc),
        json.history,
        JSON.stringify(json.history).length * 2,
        spelling.original,
      );
    },
  };
}

type Parsed = Extract<DefaultValue, { type: "json" }>;
interface VisualHistory {
  references?: ReferenceIndex;
  tree: string;
  sizes: MathSizes;
  steps: unknown;
}
const historyKey = history().spec.key!;

export function readVisualHistory(slot: HistorySlot | undefined, text: string) {
  const hit = slot?.cache.read(slot, "visual", text);
  if (!slot || !hit) return;
  const { tree, sizes, steps, references } = hit.data as VisualHistory;
  const parsed: Parsed = { type: "json", value: JSON.parse(tree) };
  return {
    parsed,
    sizes,
    references,
    original: hit.original,
    stillCached: () => slot.cache.read(slot, "visual", text) === hit,
    restore(plugin: Plugin) {
      if (plugin.spec.key !== historyKey || !plugin.spec.state) return plugin;
      // The local prosemirror-history patch rebinds steps (including marks and
      // deleted slices) to the freshly created schema. Never replay transactions.
      return new Plugin({
        ...plugin.spec,
        state: {
          ...plugin.spec.state,
          init(config, state) {
            // A plugin change must never make the Markdown inaccessible.
            try {
              return plugin.spec.resumeHistory(state.schema, steps);
            } catch {
              return plugin.spec.state!.init(config, state);
            }
          },
        },
      });
    },
  };
}

export function rememberVisualHistory(
  slot: HistorySlot | undefined,
  text: string,
  state: VisualState,
  sizes: MathSizes,
  original?: Original,
  references?: ReferenceIndex,
) {
  if (!slot || !(visualUndoDepth(state) || visualRedoDepth(state))) return;
  const plugin = historyKey.get(state);
  if (!plugin?.spec.snapshotHistory) return;
  const steps = plugin.spec.snapshotHistory(plugin.getState(state));
  // Re-parsing Markdown can merge paragraphs or marks and invalidate positional
  // steps. Keep the precise tree once per suspended, edited visual surface.
  const tree = JSON.stringify(state.doc.toJSON());
  const bytes = 2 * (tree.length + JSON.stringify([steps, sizes, references]).length);
  slot.cache.save(
    slot,
    "visual",
    text,
    { tree, sizes, steps, references },
    bytes,
    original,
  );
}
