export function normalizeWorkspaceFileName(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  return /(?:^|[^.])\.[^./\\]+$/u.test(trimmed) || trimmed.startsWith(".")
    ? trimmed
    : `${trimmed}.md`;
}

// Compare the labels users would see, within one folder, tab strip or favorites list.
// Keep full names for mixed extensions, hidden files and ambiguous titles.
export function noteStem(name: string) {
  return name.replace(/\.(?:md|markdown)$/iu, "") || name;
}

export function ambiguousNoteNames(names: readonly string[]) {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const name of names) {
    const key = noteStem(name).trim().toLowerCase();
    if (seen.has(key)) duplicates.add(key);
    seen.add(key);
  }
  return duplicates;
}
