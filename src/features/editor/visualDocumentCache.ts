import type { ReferenceIndex } from "./referenceSpelling";
import type { EquationSizes, MathSizes } from "./inlineMathView";
import type { DefaultValue } from "@milkdown/kit/core";
import type { Node as ProseMirrorNode } from "@milkdown/kit/prose/model";

type ParsedDocument = Extract<DefaultValue, { type: "json" }>;

interface Snapshot {
  readonly text: string;
  data: string | ArrayBuffer;
  weight: number;
}

// The JSON tree can be rehydrated with a new editor's schema. Never keep
// a ProseMirror Node, EditorView or plugin closure from a previous tab.
export class VisualDocumentCache {
  private readonly entries = new Map<string, Snapshot>();
  private weight = 0;

  constructor(
    private readonly maxEntries = 20,
    private readonly maxWeight = 12_000_000,
  ) {}

  async get(
    id: string,
    text: string,
  ): Promise<
    | {
        parsed: ParsedDocument;
        sizes: MathSizes;
        equations?: EquationSizes;
        references?: ReferenceIndex;
      }
    | undefined
  > {
    const hit = this.entries.get(id);
    if (!hit || hit.text !== text) return;
    this.entries.delete(id);
    this.entries.set(id, hit);
    try {
      const json =
        typeof hit.data === "string"
          ? hit.data
          : await new Response(
              new Blob([hit.data]).stream().pipeThrough(new DecompressionStream("gzip")),
            ).text();
      const [value, sizes, references, equations] = JSON.parse(json);
      if (this.entries.get(id) !== hit) return;
      return {
        parsed: { type: "json", value },
        sizes,
        references: references ?? undefined,
        equations,
      };
    } catch {
      // The Markdown source is authoritative, even if decoding failed.
      if (this.entries.get(id) === hit) this.remove(id);
      return;
    }
  }

  remember(
    id: string,
    text: string,
    doc: ProseMirrorNode,
    sizes: MathSizes = [],
    references?: ReferenceIndex,
    equations?: EquationSizes,
  ): void {
    this.remove(id);
    if (!text || text.length > Math.min(1_500_000, this.maxWeight)) return;
    // Retain one compact string, not thousands of tiny node/attribute objects.
    // The session already owns the exact source used for invalidation.
    const json = JSON.stringify(
      equations?.heights.length
        ? [doc.toJSON(), sizes, references, equations]
        : references
          ? [doc.toJSON(), sizes, references]
          : [doc.toJSON(), sizes],
    );
    const weight = json.length * 2;
    if (weight > Math.min(4_000_000, this.maxWeight)) return;
    while (this.weight + weight > this.maxWeight || this.entries.size >= this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) return;
      this.remove(oldest);
    }
    const entry = { text, data: json, weight };
    this.entries.set(id, entry);
    this.weight += weight;
    if (
      weight >= 64_000 &&
      typeof CompressionStream !== "undefined" &&
      typeof DecompressionStream !== "undefined"
    ) {
      void this.compress(id, entry, json);
    }
  }

  // Tab activation can use the plain string immediately. A late completion
  // must never resurrect an evicted, edited or closed document.
  private async compress(id: string, entry: Snapshot, json: string) {
    try {
      const stream = new Blob([json]).stream().pipeThrough(new CompressionStream("gzip"));
      const data = await new Response(stream).arrayBuffer();
      if (this.entries.get(id) !== entry || data.byteLength >= entry.weight) return;
      this.weight += data.byteLength - entry.weight;
      entry.data = data;
      entry.weight = data.byteLength;
    } catch {
      // Optional optimization. The uncompressed entry was already budgeted.
    }
  }

  retain(sessions: Readonly<Record<string, { text: string }>>): void {
    for (const [id, entry] of this.entries) {
      if (sessions[id]?.text !== entry.text) this.remove(id);
    }
  }

  private remove(id: string): void {
    const entry = this.entries.get(id);
    if (entry) this.weight -= entry.weight;
    this.entries.delete(id);
  }
}
