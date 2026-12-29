export interface LinkEdit {
  readonly role?: "image" | "definition" | "link";
  start: number;
  end: number;
  before: string;
  after: string;
}

// A detached view can have both the old URLs and unrelated stale text.
// Only map its history by destination when the complete new text matches.
export function matchesLinkEdits(
  before: string,
  after: string,
  edits?: readonly LinkEdit[],
) {
  if (!edits?.length) return false;
  let source = 0;
  let target = 0;
  for (const edit of edits) {
    if (
      edit.start < source ||
      before.slice(edit.start, edit.end) !== edit.before ||
      !after.startsWith(before.slice(source, edit.start), target)
    )
      return false;
    target += edit.start - source;
    if (!after.startsWith(edit.after, target)) return false;
    target += edit.after.length;
    source = edit.end;
  }
  return before.slice(source) === after.slice(target);
}

export function applyLinkEdits(text: string, edits: readonly LinkEdit[]) {
  let offset = 0;
  const parts: string[] = [];
  for (const edit of edits) {
    if (edit.start < offset || text.slice(edit.start, edit.end) !== edit.before)
      throw new Error("Link changed");
    parts.push(text.slice(offset, edit.start), edit.after);
    offset = edit.end;
  }
  return parts.join("") + text.slice(offset);
}
