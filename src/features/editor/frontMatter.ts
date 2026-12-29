/** Recognize a closed document header only at byte zero (or after a BOM).
 * Keep delimiters, blank lines, comments and line endings outside of Milkdown. */
export function frontMatter(text: string) {
  const open = /^\uFEFF?---[ \t]*\r?\n/u.exec(text);
  if (!open) return "";
  const end = /^(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/gmu;
  end.lastIndex = open[0].length;
  const close = end.exec(text);
  if (!close) return "";
  const inner = text.slice(open[0].length, close.index);
  // Avoid treating two horizontal rules around a prose paragraph as metadata.
  if (!/^(?:[^\s#][^\r\n]*?:(?:[ \t]|$)|%YAML\b|\{.*\}|-[ \t]+[^\s]+)/mu.test(inner))
    return "";
  const blanks = /(?:[ \t]*\r?\n)*/uy;
  blanks.lastIndex = end.lastIndex;
  blanks.exec(text);
  return text.slice(0, blanks.lastIndex);
}

export function joinFrontMatter(header: string, body: string) {
  if (!header) return body;
  return header + (body && !header.endsWith("\n") ? "\n" : "") + body;
}
