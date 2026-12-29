import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { sharedTextChange } from "./sharedTextChange";

const parser = unified().use(remarkParse).use(remarkGfm).use(remarkMath);
type Block = ReturnType<typeof parser.parse>["children"][number];
type Inline = Extract<Block, { type: "paragraph" }>["children"][number];
type Substitution = { start: number; end: number; raw: string };
type Reference = { canonical: string; raw: string; index: number; definition?: number };
type RenderReference = (markdown: string) => string;
export interface ReferenceIndex {
  definitions: string[];
  references: Reference[];
  count: number;
  // An exact JSON history snapshot can reuse already verified spans.
  spans?: Substitution[];
}

// Count delimiters in opaque text as occupied slots, never as references.
// This lets a code sample and a real link have exactly the same spelling.
function separators(value: string) {
  let count = 0;
  for (let pos = value.indexOf("]("); pos !== -1; pos = value.indexOf("](", pos + 2))
    count++;
  return count;
}

// Capture positions before remark-inline-links discards the definitions. Keep
// strings and ordinals only, never the syntax tree, editor or parser context.
export function indexReferences(source: string, blocks: readonly Block[]): ReferenceIndex {
  const targets = new Map<string, { destination: string; definition: number }>();
  const definitions: string[] = [];
  const references: Reference[] = [];
  let count = 0;
  function collect(node: Block | Inline, nested: boolean) {
    if (node.type === "definition" && node.position) {
      const title =
        node.title == null ? "" : ' "' + node.title.replaceAll('"', '\\"') + '"';
      const url = /[\s<>]/u.test(node.url) ? "<" + node.url + ">" : node.url;
      if (!targets.has(node.identifier))
        targets.set(node.identifier, {
          destination: url + title,
          definition: definitions.length,
        });
      let raw = source.slice(node.position.start.offset, node.position.end.offset);
      if (nested) raw = raw.replace(/^([ \t]*>[ \t]?)+/gmu, "");
      definitions.push(raw);
    } else if ("children" in node) node.children.forEach((child) => collect(child, true));
  }
  function visit(node: Block | Inline) {
    if (node.type === "linkReference" || node.type === "imageReference") {
      const target = targets.get(node.identifier);
      if (target && node.position && node.position.start.line === node.position.end.line) {
        const raw = source.slice(node.position.start.offset, node.position.end.offset);
        const image = node.type === "imageReference";
        const plain =
          image || (node.children.length === 1 && node.children[0]?.type === "text");
        const label = image
          ? node.alt
          : plain && node.children[0]?.type === "text"
            ? node.children[0].value
            : undefined;
        references.push({
          canonical:
            label == null
              ? ""
              : (image ? "!" : "") + "[" + label + "](" + target.destination + ")",
          raw,
          index: count,
          ...(!plain || raw.includes("\\") ? { definition: target.definition } : {}),
        });
      }
      count++;
    } else if (node.type === "link" || node.type === "image") count++;
    else if ("children" in node) node.children.forEach(visit);
    else if ("value" in node && typeof node.value === "string")
      count += separators(node.value);
  }
  blocks.forEach((block) => collect(block, false));
  if (definitions.length) blocks.forEach(visit);
  return { definitions, references, count };
}

// A multi-paragraph Replace All can cover otherwise untouched references.
// Re-anchor only if every link-bearing line and fence is identical, in
// order. Equal inline links or code examples cannot steal an occurrence.
function unchangedLines(before: string, after: string) {
  const lines = /^(?:[^\n]*\]\([^\n]*|[^\n]*(?:`{3}|~{3}|\$\$)[^\n]*)$/gmu;
  const oldRows = before.matchAll(lines);
  const offsets = new Map<number, number>();
  for (const row of after.matchAll(lines)) {
    const old = oldRows.next().value;
    if (!old || old[0] !== row[0]) return;
    offsets.set(old.index, row.index - old.index);
  }
  return oldRows.next().done ? offsets : undefined;
}

function locate(
  index: ReferenceIndex,
  text: string,
  render?: RenderReference,
): Substitution[] {
  if (index.spans) return index.spans;
  if (!index.references.length) return [];
  const spans: Substitution[] = [];
  let count = 0,
    pos = 0;
  // Marked labels can become multiple adjacent links. Use the editor's own
  // spelling for a bounded number of distinct inline fragments, once only.
  let budget = 16;
  const rendered = new Map<string, string>();
  for (const ref of index.references) {
    let canonical = ref.canonical;
    if (render && ref.definition !== undefined) {
      const sample = ref.raw + "\n\n" + index.definitions[ref.definition];
      let result = rendered.get(sample);
      if (result === undefined && sample.length <= 2048 && budget > 0) {
        budget--;
        try {
          result = render(sample).trimEnd();
        } catch {
          // Isolated fragments can depend on their original container.
          result = "";
        }
        rendered.set(sample, result);
      }
      if (result?.includes("](") && !result.includes("\n")) canonical = result;
    }
    while (count < ref.index) {
      const at = text.indexOf("](", pos);
      if (at < 0) return [];
      pos = at + 2;
      count++;
    }
    const at = text.indexOf("](", pos);
    if (at < 0) return [];
    const delimiter = canonical.indexOf("](");
    const start = at - delimiter;
    const end = start + canonical.length;
    if (
      delimiter >= 0 &&
      start >= pos &&
      text.startsWith(canonical, start) &&
      !(canonical.startsWith("[") && /[!\\]/u.test(text[start - 1] ?? ""))
    ) {
      spans.push({ start, end, raw: ref.raw });
      pos = end;
    } else pos = at + 2;
    count++;
  }
  return count + separators(text.slice(pos)) === index.count ? spans : [];
}

export function referenceSpelling(
  source: string,
  initial: string,
  captured?: ReferenceIndex,
  render?: RenderReference,
) {
  if (!source.includes("]:")) return;
  const index = captured ?? indexReferences(source, parser.parse(source).children);
  if (!index.definitions.length) return;
  const suffix = index.definitions.join("\n") + "\n";
  const replacements = locate(index, initial, render);
  let previous = initial;
  let active = replacements;
  const project = (next: string) => {
    const change = active.length ? sharedTextChange(previous, next) : null;
    if (next === initial) active = replacements;
    else if (change) {
      const delta = next.length - previous.length;
      let offsets: Map<number, number> | undefined;
      let checked = false;
      active = active.flatMap((span) => {
        if (span.end <= change.from) return [span];
        if (span.start >= change.to)
          return [{ ...span, start: span.start + delta, end: span.end + delta }];
        if (!checked) {
          checked = true;
          if (change.insert.includes("\n") && change.insert.includes("]("))
            offsets = unchangedLines(previous, next);
        }
        const shift = offsets?.get(previous.lastIndexOf("\n", span.start - 1) + 1);
        if (
          shift !== undefined &&
          next.startsWith(previous.slice(span.start, span.end), span.start + shift)
        )
          return [{ ...span, start: span.start + shift, end: span.end + shift }];
        return [];
      });
    }
    previous = next;
    let text = "",
      offset = 0;
    for (const span of active) {
      text += next.slice(offset, span.start) + span.raw;
      offset = span.end;
    }
    text += next.slice(offset);
    return text + (text.endsWith("\n") ? "\n" : "\n\n") + suffix;
  };
  return Object.assign(project, {
    snapshot: (): ReferenceIndex => ({
      definitions: index.definitions,
      references: [],
      count: 0,
      spans: active,
    }),
  });
}
