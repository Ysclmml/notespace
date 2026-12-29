import type { DesktopAdapter } from "../../infrastructure/tauri/desktopAdapter";
import { createParser, type IncomingLink } from "./renameReferences";
import type { LinkEdit } from "./linkEdits";

// Explicit checks only. Do not load image bytes, fetch URLs, follow a remote
// file authority or infer a missing file from a filtered workspace tree.
export async function checkLinks(
  adapter: DesktopAdapter,
  path: string,
  text: string,
  dirty: boolean,
  root: string,
  markdown: readonly string[],
  signal: AbortSignal,
) {
  const links: IncomingLink[] = [];
  let count = 0,
    checked = 0,
    skipped = 0;
  const label = path.split(/[/\\]/u).at(-1)!;
  if (text.length > 2 * 1024 * 1024)
    return { links, count, checked, skipped: 1, tooLarge: true };
  const parser = createParser(
    { from: path, directory: false, markdown, inspectOnly: true },
    signal,
  );
  let targets: LinkEdit[] | null;
  try {
    targets = await parser.parse(path, root, text);
  } finally {
    parser.dispose();
  }
  if (!targets || signal.aborted) throw Error("Scan interrupted");
  const rows = targets.slice(0, 1000);
  skipped += targets.length - rows.length;
  const alternatives = (entry: LinkEdit) => {
    const paths = [entry.after];
    if (
      root &&
      entry.before.startsWith("/") &&
      !entry.before.startsWith("//") &&
      !entry.after.startsWith(root + "/")
    )
      paths.push(root.replace(/\/$/u, "") + entry.after);
    return paths;
  };
  const unique = [...new Set(rows.flatMap(alternatives))];
  const status = new Map<string, string>();
  for (let i = 0; i < unique.length; i += 128) {
    if (signal.aborted) throw Error("Scan interrupted");
    const batch = unique.slice(i, i + 128);
    if (!adapter.inspectDocuments) throw Error("File inspection unavailable");
    for (const file of await adapter.inspectDocuments(batch))
      status.set(file.path, file.status);
  }
  let line = 1,
    start = 0,
    next = text.indexOf("\n");
  for (const entry of rows) {
    const results = alternatives(entry).map((p) => status.get(p));
    if (results.includes("present")) {
      checked++;
      continue;
    }
    if (!results.every((s) => s === "missing")) {
      skipped++;
      continue;
    }
    checked++;
    count++;
    if (links.length >= 200) continue;
    while (next >= 0 && next < entry.start) {
      line++;
      start = next + 1;
      next = text.indexOf("\n", start);
    }
    links.push({
      path,
      label,
      line,
      column: entry.start - start + 1,
      dirty,
      snippet: entry.before.slice(0, 240),
    });
  }
  return { links, count, checked, skipped };
}
