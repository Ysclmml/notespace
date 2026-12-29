export interface FindMatch {
  readonly from: number;
  readonly to: number;
}

export interface FindOptions {
  skipCode?: boolean;
  caseSensitive?: boolean;
  wholeWord?: boolean;
}
/** UTF-16 offsets work in both editor surfaces. */
export function findTextMatches(
  text: string,
  query: string,
  options: FindOptions = {},
): FindMatch[] {
  if (!query) return [];
  return Array.from(text.matchAll(findExpression(query, options)), (match) => ({
    from: match.index,
    to: match.index + match[0].length,
  }));
}

export function findExpression(query: string, options: FindOptions = {}) {
  // RegExp's case folding retains source offsets (lowercasing can change length).
  const pattern = query.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  const word = String.raw`[\p{L}\p{M}\p{N}_]`;
  return new RegExp(
    options.wholeWord ? "(?<!" + word + ")" + pattern + "(?!" + word + ")" : pattern,
    options.caseSensitive ? "gu" : "giu",
  );
}

export interface FindPreview {
  before: string;
  hit: string;
  after: string;
}
export interface PageFindTarget {
  selection?: () => FindMatch;
  version?: () => object;
  preview?: (match: FindMatch) => FindPreview;
  canSkipCode?: boolean;
  matches: (query: string, options?: FindOptions) => readonly FindMatch[];
  highlight: (matches: readonly FindMatch[], current: number, reveal: boolean) => void;
  focus: () => void;
  replace?: (matches: readonly FindMatch[], replacement: string) => ReplaceResult;
}

export type ReplaceResult = "stale" | "replaced" | "blocked" | "composing" | "readonly";

export const MAX_REPLACE_MATCHES = 10_000;

/** Bound expansion before allocating repeated replacement text. */
export function replacementIsSafe(
  text: string,
  matches: readonly FindMatch[],
  replacement: string,
): boolean {
  if (matches.length > MAX_REPLACE_MATCHES) return false;
  const nextLength = matches.reduce(
    (length, match) => length + replacement.length - (match.to - match.from),
    text.length,
  );
  if (nextLength > Math.max(text.length, 16 * 1024 * 1024)) return false;
  if (isOversizedInlineImagePaste(replacement)) return false;
  const fragments: string[] = [];
  let start = 0;
  for (const match of matches) {
    fragments.push(text.slice(start, match.from), replacement);
    start = match.to;
  }
  fragments.push(text.slice(start));
  return !isOversizedInlineImagePaste(fragments.join(""));
}
import { isOversizedInlineImagePaste } from "../editor/pasteGuard";
