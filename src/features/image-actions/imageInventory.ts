import type { DesktopAdapter } from "../../infrastructure/tauri/desktopAdapter";
import { createParser } from "../workspace/renameReferences";
import { applyLinkEdits, type LinkEdit } from "../workspace/linkEdits";
import { markdownImagePath } from "../editor/imageSource";

export type NoteText = { path: string; text: string };
export interface NoteImage {
  path: string;
  links: LinkEdit[];
  shared: string[];
  status: "present" | "missing" | "unreadable";
}

const imageFile = /\.(?:png|jpe?g|gif|webp|avif|bmp|svg|ico)$/iu;
const limit = 2 * 1024 * 1024;

export async function inspectImages(
  note: NoteText,
  others: NoteText[],
  adapter: DesktopAdapter,
  signal: AbortSignal,
) {
  if (signal.aborted) throw Error("cancel");
  if (note.text.length > limit) throw Error("large");
  const images = new Map<string, NoteImage>();
  const parser = createParser(
    {
      from: note.path,
      directory: false,
      markdown: [],
      inspectOnly: true,
      classifyImages: true,
    },
    signal,
  );
  let remaining = limit;
  let skipped = 0;
  try {
    const links = await parser.parse(note.path, "", note.text);
    if (!links || signal.aborted) throw Error("scan");
    for (const entry of links) {
      if (!imageFile.test(entry.after)) continue;
      let row = images.get(entry.after);
      if (!row) {
        if (images.size >= 1000) throw Error("large");
        row = { path: entry.after, links: [], shared: [], status: "unreadable" };
        images.set(entry.after, row);
      }
      row.links.push(entry);
    }
    if (images.size) {
      for (const [i, other] of others.entries()) {
        if (signal.aborted) throw Error("cancel");
        if (i >= 20 || other.text.length > remaining) {
          skipped++;
          continue;
        }
        remaining -= other.text.length;
        const refs = await parser.parse(other.path, "", other.text);
        if (!refs) {
          skipped++;
          continue;
        }
        for (const path of new Set(refs.map((r) => r.after)))
          images.get(path)?.shared.push(other.path);
      }
    }
  } finally {
    parser.dispose();
  }
  const paths = Array.from(images.keys());
  if (adapter.inspectDocuments)
    for (let i = 0; i < paths.length; i += 128) {
      if (signal.aborted) throw Error("cancel");
      const batch = await adapter.inspectDocuments(paths.slice(i, i + 128));
      for (const result of batch) {
        const row = images.get(result.path);
        if (row)
          row.status =
            result.status === "present" || result.status === "missing"
              ? result.status
              : "unreadable";
      }
    }
  return { images: Array.from(images.values()), skipped };
}

export function canCollect(row: NoteImage, directory: string) {
  return (
    row.status === "present" &&
    row.path.slice(0, row.path.lastIndexOf("/")) !==
      directory.replaceAll("\\", "/").replace(/\/$/u, "") &&
    row.links.some((l) => l.role === "image")
  );
}

// Only direct image destinations change. Markdown links and definitions may
// be shared with other references, so leave those and the originals intact.
export function collectionPlan(
  note: NoteText,
  rows: NoteImage[],
  destinations: readonly string[],
) {
  if (rows.length !== destinations.length || !rows.length || rows.length > 32)
    throw Error("count");
  const edits: LinkEdit[] = [];
  for (const [index, row] of rows.entries()) {
    const dest = destinations[index];
    if (!dest || !markdownImagePath(note.path, dest)) throw Error("invalid");
    for (const link of row.links) {
      if (link.role !== "image") continue;
      const suffix = link.before.match(/[?#].*$/u)?.[0] ?? "";
      if (link.before !== dest + suffix) edits.push({ ...link, after: dest + suffix });
    }
  }
  edits.sort((a, b) => a.start - b.start);
  if (!edits.length) throw Error("unchanged");
  return { text: note.text, edits, after: applyLinkEdits(note.text, edits) };
}

export type CollectionPlan = ReturnType<typeof collectionPlan>;
type Update = (plan: CollectionPlan, commit: boolean) => boolean;
const handlers = new WeakMap<Element, Update>();
export function installImageCollection(host: Element, update: Update) {
  handlers.set(host, update);
  return () => handlers.delete(host);
}
export function updateImages(
  host: Element,
  mode: "visual" | "source",
  plan: CollectionPlan,
  commit: boolean,
) {
  const surface = host.querySelector(
    mode === "visual" ? ".visual-markdown-editor" : ".markdown-editor__source-host",
  );
  return !!surface && !!handlers.get(surface)?.(plan, commit);
}
