import { sourcePositionAtLine } from "../navigation/sourcePositionAtLine";
import type { WorkspaceSearchMatch } from "./types";

// Only on explicit result activation. Rust reports UTF-16 offsets inside a
// bounded snippet, including any leading ellipsis. Never rerun a search regex.
export function resolveSearchHit(text: string, hit: WorkspaceSearchMatch) {
  const { snippet, snippetMatchStart: start, snippetMatchEnd: end } = hit;
  if (start < 0 || end <= start || end > snippet.length) return null;
  const prefix = hit.column - 1 > start && snippet.startsWith("…") ? 1 : 0;
  const suffix = snippet.endsWith("…") && end < snippet.length ? 1 : 0;
  const context = snippet.slice(prefix, snippet.length - suffix).replace(/\r$/u, "");
  const offset = start - prefix;
  const position = sourcePositionAtLine(text, hit.line, hit.column);
  if (
    context &&
    offset >= 0 &&
    position >= offset &&
    text.startsWith(context, position - offset)
  )
    return { position, line: hit.line };
  // A changed document may have shifted lines. Prefer a unique full context.
  // If its adjacent words changed too, only a complete, unique literal is safe.
  const unique = (needle: string) => {
    if (!needle) return -1;
    const first = text.indexOf(needle);
    return first >= 0 && text.indexOf(needle, first + 1) < 0 ? first : -1;
  };
  const found = unique(context);
  const next =
    found >= 0
      ? found + offset
      : !hit.contextOnly && end - start === hit.matchLength
        ? unique(snippet.slice(start, end))
        : -1;
  if (next < 0) return null;
  let line = 1;
  for (let i = text.indexOf("\n"); i >= 0 && i < next; i = text.indexOf("\n", i + 1))
    line++;
  return { position: next, line };
}
