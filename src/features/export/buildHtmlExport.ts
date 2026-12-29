import katex from "katex";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import { markdownImagePath } from "../editor/imageSource";
import { frontMatter } from "../editor/frontMatter";
import {
  calloutType,
  isProgressColumn,
  progressValue,
  columnTone,
} from "../editor/tableStatus";
import { normalizeMathDelimiters } from "../markdown-math/normalizeMathDelimiters";
import { markdownHeadingSlug } from "../workspace/outlineModel";
import remarkMath from "remark-math";

export interface HtmlExportOptions {
  title: string;
  documentPath?: string;
  /** Used by the portable-export preparation step, never by the editor. */
  imageSource?: (source: string | null, original: string) => string;
  mermaidMarkup?: (source: string) => string;
  portable?: boolean;
  pdf?: boolean;
  /** Namespace links only when exporting an explicit collection. */
  collection?: { index: number; destinations: ReadonlyMap<string, number> };
}

// Only the fields consumed by the renderer are needed. The actual syntax tree is
// produced by the same remark parser and GFM extension used by Milkdown.
interface MarkdownNode {
  type: string;
  children?: readonly MarkdownNode[];
  value?: string;
  url?: string;
  title?: string | null;
  alt?: string | null;
  identifier?: string;
  depth?: number;
  ordered?: boolean | null;
  start?: number | null;
  checked?: boolean | null;
  lang?: string | null;
  align?: readonly ("left" | "right" | "center" | null)[] | null;
}

const parser = unified().use(remarkParse).use(remarkMath).use(remarkGfm);
export const MAX_HTML_EXPORT_SOURCE_BYTES = 8 * 1024 * 1024;
const MAX_MATH_SOURCE_LENGTH = 16_384;
const SCHEME = /^[a-z][a-z\d+.-]*:/iu;
const WINDOWS_PATH = /^[a-z]:[\\/]/iu;
const ABSOLUTE_DOCUMENT_PATH = /^(?:\/|[a-z]:[\\/]|file:)/iu;
const EXPORT_STYLES = `
:root { color-scheme: light; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; color: #262932; background: #fff; }
body { margin: 0; padding: 40px 24px 64px; }
main { max-width: 1040px; margin: 0 auto; overflow-wrap: anywhere; line-height: 1.75; }
h1, h2, h3, h4, h5, h6 { line-height: 1.4; font-weight: 600; margin: 1.32em 0 .5em; color: #1f2330; scroll-margin-top: 24px; }
h1 { font-size: 1.88em; letter-spacing: -.013em; }
main > :first-child, article > :first-child { margin-top: 0; }
h2 { font-size: 1.35em; } h3 { font-size: 1.15em; }
p { margin: .85em 0; } a { color: #345594; text-underline-offset: .18em; text-decoration-color: #b5c3dc; } a:hover { text-decoration-color: currentColor; }
.prose-links { font-size: .9em; line-height: 1.55; word-spacing: .12em; color: #596172; }
.prose-links a:not(:hover, :focus-visible) { font-weight: 500; text-decoration-color: transparent; }
blockquote { margin: 1em 0; border-radius: 8px; padding: .25em 1em; background: #f8f9fb; color: #404359; }
blockquote > p { margin: .2em 0; }
blockquote[data-callout] { --tone:#345594; background:color-mix(in srgb,var(--tone) 6%,white); padding-block:.5em; }
blockquote[data-callout="tip"] { --tone:#206944; }
blockquote[data-callout="important"] { --tone:#794899; }
blockquote[data-callout="warning"] { --tone:#8c500e; }
blockquote[data-callout="caution"] { --tone:#a33228; }
blockquote[data-callout]>p:first-child {white-space:pre-line}
blockquote[data-callout]>p:first-child::first-line { color:var(--tone); font-weight:600; font-size:.84em; letter-spacing:.02em; }
td[data-progress]::before { content:""; float:right; height:6px; width:clamp(0px,100% - 5em,11em); margin-top:calc(.825em - 3px); border-radius:3px; background:linear-gradient(to right,var(--measure,#497ed1) var(--table-progress),#dde1e9 var(--table-progress)); }
td.align-right[data-progress]::before { float:left; }
td[data-progress="100%"] { --measure:#249577; }
@media screen { .table-scroll:has(tbody tr:nth-child(12)){max-height:72vh} th{position:sticky;top:0;z-index:1} }
pre { overflow-x: auto; padding: 18px; border: 1px solid #dce1e9; border-radius: 8px; background: #f6f7fa; line-height: 1.55; }
code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: .9em; }
:not(pre) > code { padding: .12em .3em; border-radius: 4px; background: #edf0f5; }
pre code { white-space: pre; overflow-wrap: normal; }
img { max-width: 100%; height: auto; border-radius: 6px; } hr { border: 0; border-top: 1px solid #dce1e9; margin: 2em 0; }
.table-scroll { overflow-x: auto; margin: 1.2em 0; }
table { border-collapse: separate; border-spacing: 0; width: 100%; font-size: .92em; line-height: 1.65; font-variant-numeric: tabular-nums; }
th, td { padding: 10px 12px; min-width: 100px; vertical-align: middle; }
tbody tr:nth-child(even) { background: #f9fafc; }
th { background: #eff2f5; text-align: left; font-weight: 600; color: #30343b; }
th:first-child { border-top-left-radius: 6px; } th:last-child { border-top-right-radius: 6px; }
[data-status] { padding: .16em .4em; border-radius: 4px; box-decoration-break: clone; }
[data-status="done"] { color: #206944; background: #e9f6ef; }
[data-status="active"] { color: #345594; background: #eaf0fb; }
[data-status="pending"] { color: #8c500e; background: #fcf1e3; }
[data-status="blocked"] { color: #a33228; background: #fff0ef; }
[data-status="muted"] { color: #505c70; background: #edf0f5; }
.align-left { text-align: left; } .align-center { text-align: center; } .align-right { text-align: right; }
ul, ol { padding-left: 1.7em; } li { padding-left: .15em; } li > p { margin: .4em 0; }
.task { list-style: none; } .task input { appearance: none; margin: 0 .7em 0 -1.65em; width: 1em; height: 1em; vertical-align: -.08em; border: 1.5px solid currentColor; border-radius: 2px; color: #5c6678; opacity: 1; }
.task input:checked::after { content: ""; display: block; width: .22em; height: .5em; margin: .02em auto; border: solid currentColor; border-width: 0 1.5px 1.5px 0; transform: rotate(45deg); }
.unresolved-image { display: inline-block; padding: .5em .8em; border: 1px dashed #adb7c9; border-radius: 6px; color: #586171; }
.mermaid-label { font-size: .8em; color: #586171; margin-bottom: -.7em; }
.mermaid-diagram { margin: 1.4em 0; text-align: center; }
.mermaid-diagram > svg { max-width: 100%; height: auto; }
.mermaid-diagram foreignObject p { margin: 0; padding: 0; line-height: inherit; }
.mermaid-diagram foreignObject code { font-size: inherit; padding: 0; }
.math-inline { white-space: nowrap; }
.math-display { margin: 1.2em 0; overflow-x: auto; text-align: center; }
.math-display > .katex { display: inline-block; max-width: 100%; }
.math-error { color: #8b2c2c; border: 1px dashed #d8a5a5; border-radius: 5px; background: #fff7f7; }
.math-error.math-inline { padding: .08em .28em; }
.math-error.math-display { padding: .7em 1em; text-align: left; white-space: pre-wrap; }
.raw-html { white-space: pre-wrap; } .footnotes { font-size: .9em; border-top: 1px solid #dce1e9; margin-top: 2em; }
@media screen and (max-width: 600px) {
  body { padding: 20px 16px 40px; } h1 { font-size: 1.8em; }
  th, td { min-width: 4em; padding: 8px 6px; }
  [data-status] { padding-inline: .2em; }
}
article + article { margin-top: 3em; break-before: page; }
.collection-title { font-size: .9em; color: #586171; margin-top: 2em; }
@page { size: A4; margin: 18mm; }
@media print { :is(h1,h2,h3,h4,h5,h6):has(+ pre.long-code) { break-before: page; } pre.long-code { break-inside: auto; } }
@media print { body { padding: 0; font-size: 11pt; } main { max-width: none; } h1,h2,h3,h4,h5,h6 { break-after: avoid; } p, pre { orphans: 3; widows: 3; } pre, pre code { white-space: pre-wrap; overflow-wrap: anywhere; } pre { overflow: visible; padding: 0; border: 0; border-radius: 0; background: transparent; } img, tr, pre, .mermaid-diagram { break-inside: avoid; } img { max-height: 240mm; object-fit: contain; } .mermaid-diagram > svg { max-height: 240mm; } .table-scroll { overflow: visible; } table { width: 100%; table-layout: fixed; } th,td { min-width: 0; padding: .4em .5em; } thead { display: table-header-group; } }
`;

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/gu, (character) => {
    switch (character) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });
}

function hasControlCharacter(value: string): boolean {
  return Array.from(value).some((character) => {
    const point = character.charCodeAt(0);
    return point < 32 || point === 127;
  });
}

/** Resolve references without reading a file, creating an image or making a request. */
function exportUrl(
  value: string,
  documentPath: string | undefined,
  image: boolean,
): string | null {
  const reference = value.trim();
  if (!reference || hasControlCharacter(reference)) return null;
  if (reference.startsWith("#")) return image ? null : reference;
  if (reference.startsWith("//") || reference.startsWith("\\\\")) return null;

  if (SCHEME.test(reference) && !WINDOWS_PATH.test(reference)) {
    try {
      const url = new URL(reference);
      if (url.protocol === "https:" || url.protocol === "http:") {
        return url.hostname ? url.href : null;
      }
      if (!image && url.protocol === "mailto:") return url.href;
      if (url.protocol !== "file:" || (url.hostname && url.hostname !== "localhost"))
        return null;
    } catch {
      return null;
    }
  }

  const sourcePath =
    documentPath && ABSOLUTE_DOCUMENT_PATH.test(documentPath) ? documentPath : "";
  const path = markdownImagePath(sourcePath, reference);
  if (!path || hasControlCharacter(path)) return null;
  const encodedPath = path.split("/").map(encodeURIComponent).join("/");
  const fileUrl = WINDOWS_PATH.test(path)
    ? `file:///${encodedPath.replace(/^([a-z])%3A/iu, "$1:")}`
    : `file://${encodedPath}`;
  // The path resolver consumes escapes in the path only. Retain a link's
  // fragment/query separately (for example an SVG view fragment).
  const suffix = reference.match(/[?#].*$/u)?.[0] ?? "";
  return `${fileUrl}${suffix}`;
}

function nodeText(node: MarkdownNode): string {
  return node.value ?? node.alt ?? node.children?.map(nodeText).join("") ?? "";
}

/** Export a snapshot of the supplied Markdown, independent of editor mode/DOM. */
export function buildHtmlExport(content: string, options: HtmlExportOptions): string {
  return htmlDocument(options, articleBody(content, options));
}

export interface ExportChapter {
  content: string;
  documentPath?: string;
  title: string;
}

export function buildCollection(
  chapters: readonly ExportChapter[],
  options: HtmlExportOptions,
) {
  let bytes = 0;
  const destinations = new Map<string, number>();
  chapters.forEach(({ documentPath, content }, index) => {
    if (
      content.length > MAX_HTML_EXPORT_SOURCE_BYTES ||
      (bytes += new TextEncoder().encode(content).length) > MAX_HTML_EXPORT_SOURCE_BYTES
    ) {
      throw Object.assign(new Error("Collection exceeds 8 MiB."), {
        code: "htmlExportSourceTooLarge",
      });
    }
    const url = documentPath && exportUrl(documentPath, undefined, false);
    if (url) destinations.set(url, index);
  });
  const toc = chapters
    .map((chapter, i) => `<li><a href="#doc-${i}">${escapeHtml(chapter.title)}</a></li>`)
    .join("");
  const articles = chapters.map(({ content, documentPath, title }, index) => {
    const body = articleBody(content, {
      ...options,
      documentPath,
      collection: { index, destinations },
    });
    return `<article id="doc-${index}"><div class="collection-title">${index + 1} · ${escapeHtml(title)}</div>${body}</article>`;
  });
  return htmlDocument(options, `<nav><ol>${toc}</ol></nav>${articles.join("")}`);
}

function articleBody(content: string, options: HtmlExportOptions): string {
  // Edits and ordinary text pastes can grow a normal session after its initial
  // file preflight. Check again before parsing, including unsaved documents.
  // UTF-16 length cheaply rejects obviously oversized input without encoding it.
  if (
    content.length > MAX_HTML_EXPORT_SOURCE_BYTES ||
    new TextEncoder().encode(content).byteLength > MAX_HTML_EXPORT_SOURCE_BYTES
  ) {
    throw Object.assign(new Error("HTML export supports Markdown up to 8 MiB."), {
      code: "htmlExportSourceTooLarge",
    });
  }
  const root: MarkdownNode = parser.parse(
    normalizeMathDelimiters(content.slice(frontMatter(content).length)),
  );
  const definitions = new Map<string, MarkdownNode>();
  const footnotes = new Map<string, MarkdownNode>();
  const headingIds = new WeakMap<MarkdownNode, string>();
  const usedIds = new Set<string>();
  const nextSuffix = new Map<string, number>();
  function allocateId(value: string): string {
    const base = value || "section";
    let id = base;
    let suffix = nextSuffix.get(base) ?? 1;
    while (usedIds.has(id)) id = `${base}-${suffix++}`;
    nextSuffix.set(base, suffix);
    usedIds.add(id);
    return options.collection ? `doc-${options.collection.index}-${id}` : id;
  }
  const pending = [root];
  while (pending.length) {
    const node = pending.pop();
    if (!node) continue;
    if (node.type === "heading") {
      headingIds.set(node, allocateId(markdownHeadingSlug(nodeText(node))));
    }
    if (
      node.identifier &&
      node.type === "definition" &&
      !definitions.has(node.identifier)
    ) {
      definitions.set(node.identifier, node);
    }
    if (node.identifier && node.type === "footnoteDefinition")
      footnotes.set(node.identifier, node);
    const nested = node.children ?? [];
    for (let index = nested.length - 1; index >= 0; index -= 1) {
      const child = nested[index];
      if (child) pending.push(child);
    }
  }

  const footnoteNumbers = new Map<string, number>();
  const footnoteIds = new Map<string, string>();
  const children = (node: MarkdownNode): string =>
    (node.children ?? []).map(render).join("");

  function link(node: MarkdownNode, definition = node): string {
    const label = children(node);
    let url = exportUrl(definition.url ?? "", options.documentPath, false);
    if (!url) return label;
    if (options.collection) {
      const split = url.indexOf("#");
      const index =
        split === 0
          ? options.collection.index
          : options.collection.destinations.get(split < 0 ? url : url.slice(0, split));
      if (index !== undefined) {
        const anchor = split < 0 ? "" : url.slice(split + 1);
        url = "#doc-" + index + (anchor ? "-" + anchor : "");
      }
    }
    const title = definition.title ? ` title="${escapeHtml(definition.title)}"` : "";
    return `<a href="${escapeHtml(url)}"${title} rel="noreferrer">${label}</a>`;
  }

  function image(node: MarkdownNode, definition = node): string {
    const original = definition.url ?? "";
    const resolved = exportUrl(original, options.documentPath, true);
    const source = options.imageSource?.(resolved, original) ?? resolved;
    const alt = escapeHtml(node.alt ?? "");
    if (!source) {
      return `<span class="unresolved-image" role="img" aria-label="${alt || "Image"}">${alt ? `${alt} — ` : ""}${escapeHtml(definition.url ?? "")}</span>`;
    }
    const title = definition.title ? ` title="${escapeHtml(definition.title)}"` : "";
    return `<img src="${escapeHtml(source)}" alt="${alt}"${title} loading="eager" referrerpolicy="no-referrer">`;
  }

  function math(node: MarkdownNode, displayMode: boolean): string {
    const source = node.value ?? "";
    try {
      if (source.length > MAX_MATH_SOURCE_LENGTH) {
        throw new Error("math source is too long");
      }
      // MathML keeps the exported HTML single-file and script-free: unlike the
      // HTML output it does not require KaTeX CSS or external font assets.
      const markup = katex.renderToString(source, {
        displayMode,
        maxExpand: 1_000,
        maxSize: 20,
        output: "mathml",
        strict: "error",
        throwOnError: true,
        trust: false,
      });
      return displayMode
        ? `<div class="math-display" role="math">${markup}</div>\n`
        : `<span class="math-inline" role="math">${markup}</span>`;
    } catch {
      const fallback = escapeHtml(displayMode ? `$$\n${source}\n$$` : `$${source}$`);
      return displayMode
        ? `<pre class="math-error math-display"><code>${fallback}</code></pre>\n`
        : `<code class="math-error math-inline">${fallback}</code>`;
    }
  }

  function plainCell(cell: MarkdownNode) {
    const parts = cell.children;
    return parts?.length === 1 && parts[0]?.type === "text" ? (parts[0].value ?? "") : "";
  }

  function render(node: MarkdownNode): string {
    switch (node.type) {
      case "root":
        return (node.children ?? [])
          .map((block, index, blocks) => {
            const prev = blocks[index - 1];
            if (
              prev?.type === "heading" &&
              prev.depth === 1 &&
              block.type === "paragraph" &&
              block.children
            ) {
              let count = 0;
              const linksOnly = block.children.every((part) => {
                if (part.type === "link" || part.type === "linkReference") {
                  count++;
                  return true;
                }
                return part.type === "text" && /^[\s/·•|｜、›→—]+$/u.test(part.value ?? "");
              });
              if (linksOnly && count >= 2 && nodeText(block).length <= 512)
                return `<p class="prose-links">${children(block)}</p>\n`;
            }
            return render(block);
          })
          .join("");
      case "text":
        return escapeHtml(node.value ?? "");
      case "paragraph":
        return `<p>${children(node)}</p>\n`;
      case "heading": {
        const slug =
          headingIds.get(node) ?? allocateId(markdownHeadingSlug(nodeText(node)));
        const depth = Math.min(6, Math.max(1, node.depth ?? 1));
        return `<h${depth} id="${escapeHtml(slug)}">${children(node)}</h${depth}>\n`;
      }
      case "emphasis":
        return `<em>${children(node)}</em>`;
      case "strong":
        return `<strong>${children(node)}</strong>`;
      case "delete":
        return `<del>${children(node)}</del>`;
      case "inlineCode":
        return `<code>${escapeHtml(node.value ?? "")}</code>`;
      case "inlineMath":
        return math(node, false);
      case "math":
        return math(node, true);
      case "break":
        return "<br>\n";
      case "thematicBreak":
        return "<hr>\n";
      case "blockquote": {
        const p = node.children?.[0];
        const first = p?.children?.[0];
        const marker =
          p?.type === "paragraph" &&
          first?.type === "text" &&
          (p.children?.length === 1 ||
            first.value?.includes("\n") ||
            p.children?.[1]?.type === "break")
            ? calloutType(first.value ?? "")
            : undefined;
        return `<blockquote${marker ? ` data-callout="${marker}"` : ""}>${children(node)}</blockquote>\n`;
      }
      case "list": {
        const tag = node.ordered ? "ol" : "ul";
        const start =
          node.ordered && node.start != null && node.start !== 1
            ? ` start="${node.start}"`
            : "";
        return `<${tag}${start}>${children(node)}</${tag}>\n`;
      }
      case "listItem": {
        const task = node.checked != null;
        const checkbox = task
          ? `<input type="checkbox" disabled${node.checked ? " checked" : ""}>`
          : "";
        const body = (node.children ?? [])
          .map((child, index) => {
            if (task && index === 0 && child.type === "paragraph") {
              return `<p>${checkbox}${children(child)}</p>\n`;
            }
            return render(child);
          })
          .join("");
        return `<li${task ? ' class="task"' : ""}>${body}</li>\n`;
      }
      case "code": {
        const language = node.lang?.trim() ?? "";
        if (language.toLowerCase() === "mermaid" && options.mermaidMarkup) {
          return options.mermaidMarkup(node.value ?? "");
        }
        const className = language ? ` class="language-${escapeHtml(language)}"` : "";
        const label =
          language.toLowerCase() === "mermaid"
            ? '<p class="mermaid-label">Mermaid · 源码 / source</p>'
            : "";
        const longCode = (node.value ?? "").split("\n", 42).length > 40;
        return `${label}<pre${longCode ? ' class="long-code"' : ""}><code${className}>${escapeHtml(node.value ?? "")}\n</code></pre>\n`;
      }
      case "html":
        return `<code class="raw-html">${escapeHtml(node.value ?? "")}</code>`;
      case "link":
        return link(node);
      case "image":
        return image(node);
      case "linkReference": {
        const definition = definitions.get(node.identifier ?? "");
        return definition ? link(node, definition) : children(node);
      }
      case "imageReference": {
        const definition = definitions.get(node.identifier ?? "");
        return image(node, definition ?? node);
      }
      case "definition":
      case "footnoteDefinition":
        return "";
      case "footnoteReference": {
        const identifier = node.identifier ?? "";
        if (!footnotes.has(identifier)) return escapeHtml(`[^${identifier}]`);
        const number = footnoteNumbers.get(identifier) ?? footnoteNumbers.size + 1;
        footnoteNumbers.set(identifier, number);
        const id =
          footnoteIds.get(identifier) ?? allocateId(`notespace-footnote-${number}`);
        footnoteIds.set(identifier, id);
        return `<sup><a href="#${escapeHtml(id)}">${number}</a></sup>`;
      }
      case "table": {
        const progress = node.children?.[0]?.children?.map((cell) =>
          isProgressColumn(plainCell(cell)),
        );
        const statuses = node.children?.[0]?.children?.map((cell) =>
          columnTone(plainCell(cell)),
        );
        const rows = (node.children ?? []).map((row, index) => {
          const cellTag = index === 0 ? "th" : "td";
          const cells = (row.children ?? [])
            .map((cell, column) => {
              const alignment = node.align?.[column];
              const className = alignment ? ` class="align-${alignment}"` : "";
              const tone = index && statuses?.[column]?.(plainCell(cell).trim());
              const amount = index && progress?.[column] && progressValue(plainCell(cell));
              const meter = amount
                ? ` data-progress="${amount}" style="--table-progress:${amount}"`
                : "";
              const body = children(cell);
              const value = tone ? `<span data-status="${tone}">${body}</span>` : body;
              return `<${cellTag}${className}${meter}>${value}</${cellTag}>`;
            })
            .join("");
          return `<tr>${cells}</tr>`;
        });
        return `<div class="table-scroll"><table><thead>${rows[0] ?? ""}</thead><tbody>${rows.slice(1).join("")}</tbody></table></div>\n`;
      }
      default:
        return node.value ? escapeHtml(node.value) : children(node);
    }
  }

  const body = render(root);
  const notes: string[] = [];
  // Rendering one note may discover another reference. Map iteration preserves
  // that order and each definition is rendered at most once, including cycles.
  for (const identifier of footnoteNumbers.keys()) {
    const definition = footnotes.get(identifier);
    const id = footnoteIds.get(identifier);
    if (definition)
      notes.push(`<li id="${escapeHtml(id ?? "")}">${children(definition)}</li>`);
  }
  const notesHtml = notes.length
    ? `<section class="footnotes"><ol>${notes.join("")}</ol></section>`
    : "";
  return body + notesHtml;
}

// macOS WebKit prints Unicode fragments as links to the temporary HTML file.
// Assign short destinations only to our generated headings, chapters and notes.
// Run before inserting diagrams. User text and code are already HTML-escaped.
function pdfAnchors(body: string) {
  if (!body.includes('<a href="#')) return body;
  const ids = new Map<string, string>();
  const mapped = body.replace(
    /<(h[1-6]|article|li) id="([^"]+)">/gu,
    (_, tag: string, id: string) => {
      const destination = "ns-" + ids.size;
      ids.set(id, destination);
      return `<${tag} id="${destination}">`;
    },
  );
  return mapped.replace(/<a href="#([^"]*)"/gu, (_, value: string) => {
    let fragment = value;
    try {
      fragment = decodeURIComponent(value);
    } catch {
      /* Broken escapes have no destination. */
    }
    const id = ids.get(fragment) ?? ids.get(markdownHeadingSlug(fragment));
    // Never emit a dead link to a private scratch path for missing headings.
    return id ? `<a href="#${id}"` : "<a";
  });
}

function htmlDocument(options: HtmlExportOptions, content: string) {
  if (options.pdf) content = pdfAnchors(content);
  return `<!doctype html>\n<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${options.portable ? "data:" : "file: http: https:"}; style-src 'unsafe-inline'; script-src 'none'; base-uri 'none'; form-action 'none'"><title>${escapeHtml(options.title)}</title><style>${EXPORT_STYLES}</style></head><body><main>${content}</main></body></html>\n`;
}
