import { type extractOutline, markdownHeadingSlug } from "../workspace/outlineModel";
import { relativeLink } from "../workspace/linkPaths";
import type { QuickOpenCandidate } from "../workspace/QuickOpen";

export interface LinkCatalog {
  files: readonly QuickOpenCandidate[];
  read: (path: string) => Promise<string | undefined>;
}
export interface LinkQuery {
  from: number;
  to: number;
  query: string;
  label?: string;
}
export interface Suggestion {
  label: string;
  detail: string;
  href: string;
  path: string;
}
export function linkQuery(prefix: string, caret: number, after: string): LinkQuery | null {
  // The shorthand is input only. Files always receive standard Markdown.
  const m = /(?:\[\[|\[([^[\]\n]+)\]\()([^[\]\n()]{0,256})$/u.exec(prefix);
  if (
    !m ||
    prefix[m.index - 1] === "!" ||
    prefix[m.index - 1] === "\\" ||
    /^(?:[a-z][a-z+.-]*:|\/\/)/iu.test(m[2]!)
  )
    return null;
  const close = m[1] === undefined ? "]]" : ")";
  return {
    from: caret - m[0].length,
    to: caret + (after.startsWith(close) ? close.length : 0),
    query: m[2]!,
    label: m[1],
  };
}

export function linkFiles(
  catalog: LinkCatalog,
  source: string,
  input: string,
): Suggestion[] {
  const key = (s: string) => s.toLocaleLowerCase().replace(/[\s_-]+/gu, "");
  let query = input;
  try {
    query = decodeURIComponent(query);
  } catch {
    /* A partial escape is normal while typing. */
  }
  const needle = key(query.trim().replace(/^\.\//u, ""));
  const seen = new Set<string>();
  const folder = source.slice(
    0,
    Math.max(source.lastIndexOf("/"), source.lastIndexOf("\\")) + 1,
  );
  const choices: { score: number; entry: Suggestion }[] = [];
  for (const { node, workspace } of catalog.files) {
    if (node.kind !== "markdown" || seen.has(node.path) || node.path === source) continue;
    seen.add(node.path);
    const name = node.name.replace(/\.(?:md|markdown)$/iu, "");
    const label = key(name);
    const detail = workspace.name + "/" + node.relativePath;
    const byPath = needle.includes("/") ? key(relativeLink(source, node.path)) : null;
    const rank =
      label === needle || key(node.name) === needle || byPath === needle
        ? 0
        : label.startsWith(needle)
          ? 1
          : label.includes(needle)
            ? 2
            : key(detail).includes(needle) || byPath?.includes(needle)
              ? 3
              : 4;
    if (rank === 4) continue;
    const score = rank * 2 + (needle && folder && node.path === folder + node.name ? 0 : 1);
    if (choices.length === 8 && score >= choices[7]!.score) continue;
    choices.push({
      score,
      entry: {
        path: node.path,
        label: name,
        detail,
        href: relativeLink(source, node.path),
      },
    });
    choices.sort((a, b) => a.score - b.score);
    if (choices.length > 8) choices.pop();
    if (!needle && choices.length === 8) break;
  }
  return choices.map((c) => c.entry);
}
export function headingLinks(
  target: Suggestion,
  items: ReturnType<typeof extractOutline>,
  query: string,
) {
  const needle = query.trim().toLocaleLowerCase();
  const seen = new Map<string, number>();
  const options: Suggestion[] = [];
  for (const item of items) {
    const slug = markdownHeadingSlug(item.title);
    if (!slug) continue;
    const n = seen.get(slug) ?? 0;
    seen.set(slug, n + 1);
    if (!item.title.toLocaleLowerCase().includes(needle)) continue;
    const fragment = slug + (n ? "-" + n : "");
    options.push({
      ...target,
      label: item.title,
      detail: target.label + " · L" + item.line,
      href: target.href + "#" + fragment,
    });
    if (options.length === 8) break;
  }
  return options;
}
export function linkMarkdown(label: string, href: string) {
  return "[" + label.replace(/[\\[\]*_`~|]/gu, "\\$&") + "](" + href + ")";
}
