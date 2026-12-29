import { linkMarkdown } from "../editor/linkCompletion";
import { encodePath, relativeLink } from "../workspace/linkPaths";
import { markdownHeadingSlug, type OutlineItem } from "../workspace/outlineModel";

export type ReadingMark = {
  path: string;
  title: string;
  anchor: string;
  note?: string;
  createdAt?: number;
  selection?: { from: number; to: number; quote: string };
};
export const MAX_MARKS = 300;
export const MAX_QUOTE = 2000;
const key = "notespace.reading-marks.v1";

export function sectionMarks(path: string, items: readonly OutlineItem[]): ReadingMark[] {
  const counts = new Map<string, number>();
  return items.map(({ title }) => {
    const slug = markdownHeadingSlug(title);
    const n = counts.get(slug) ?? 0;
    counts.set(slug, n + 1);
    return { path, title, anchor: slug && n ? slug + "-" + n : slug };
  });
}

export function sameMark(a: ReadingMark, b: ReadingMark) {
  return (
    a.path === b.path &&
    a.anchor === b.anchor &&
    a.selection?.from === b.selection?.from &&
    a.selection?.quote === b.selection?.quote
  );
}

export function sourceLink(mark: ReadingMark, destination?: string) {
  const path = mark.path.replaceAll("\\", "/");
  const url =
    destination && !destination.startsWith("untitled://")
      ? relativeLink(destination, path)
      : (path.startsWith("/") ? "file://" : "file:///") + encodePath(path, true);
  const label = path.split("/").at(-1)! + (mark.title ? " · " + mark.title : "");
  return linkMarkdown(
    label.replace(/[\r\n]/gu, " "),
    url + (mark.anchor ? "#" + mark.anchor : ""),
  );
}

export function excerpt(mark: ReadingMark, destination?: string) {
  // Quoted text remains literal even if it contains image syntax or raw HTML.
  const literal = (text: string) => text.replace(/[\\!#*+.\-<=>[\]^_\x60{}|~$&]/gu, "\\$&");
  return (
    literal(mark.selection!.quote)
      .split("\n")
      .map((line) => "> " + line)
      .join("\n") +
    "\n\n" +
    (mark.note ? literal(mark.note).replace(/\s*\n\s*/gu, " ") + "\n\n" : "") +
    sourceLink(mark, destination) +
    "\n"
  );
}

export function collectExcerpts(marks: readonly ReadingMark[], destination?: string) {
  return marks
    .filter((mark) => mark.selection)
    .map((mark) => excerpt(mark, destination))
    .join("\n");
}

export function loadMarks(): ReadingMark[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((m: ReadingMark) => {
        if (
          !m ||
          (m.note !== undefined && (typeof m.note !== "string" || m.note.length > 500)) ||
          (m.createdAt !== undefined && !Number.isSafeInteger(m.createdAt)) ||
          typeof m.path !== "string" ||
          !/^(?:\/|[a-z]:[\\/])/iu.test(m.path) ||
          typeof m.anchor !== "string" ||
          typeof m.title !== "string"
        )
          return false;
        const s = m.selection;
        return (
          s === undefined ||
          Boolean(
            s &&
            Number.isSafeInteger(s.from) &&
            s.from >= 0 &&
            Number.isSafeInteger(s.to) &&
            s.to > s.from &&
            typeof s.quote === "string" &&
            s.quote.length > 0 &&
            s.quote.length <= MAX_QUOTE,
          )
        );
      })
      .slice(0, MAX_MARKS);
  } catch {
    return [];
  }
}
export function saveMarks(marks: readonly ReadingMark[]) {
  try {
    localStorage.setItem(key, JSON.stringify(marks));
    return true;
  } catch {
    return false;
  }
}
