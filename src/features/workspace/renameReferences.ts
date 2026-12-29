import type { AppState, AppStateAction } from "../../app/state";
import type { WorkspaceSearchMatch } from "../workspace-search/types";
import type {
  DesktopAdapter,
  RenamedEntry,
  ReferenceCandidates,
  WorkspaceNode,
} from "../../infrastructure/tauri/desktopAdapter";
import { pathAfterRename, siblingPath } from "./renameEntry";
import type { RenameTarget } from "./renameLinks";
import { applyLinkEdits, type LinkEdit } from "./linkEdits";

export interface ReferenceFile {
  path: string;
  label: string;
  edits: LinkEdit[];
  revision?: string;
  editorKey?: number;
  dirty: boolean;
  original?: string;
}
export type ReferenceSkipReasons = NonNullable<ReferenceCandidates["skipReasons"]> &
  Partial<Record<"conflict" | "parse" | "unknown", number>>;

export interface ReferencePlan {
  skipReasons?: ReferenceSkipReasons;
  sourceRevision?: string;
  attachments?: {
    path: string;
    status: "present" | "missing" | "unreadable" | "unchecked";
  }[];
  uninspected?: number;
  files: ReferenceFile[];
  skipped: number;
}

interface Workspace {
  selection: { path: string; name: string };
  nodes: readonly WorkspaceNode[];
}

// Created only for this rename, then terminated so no workspace data is retained.
export function createParser(target: RenameTarget, signal: AbortSignal) {
  let worker: Worker | undefined;
  let fallback: ReturnType<typeof import("./renameLinks").linkRewriter> | undefined;
  return {
    async parse(path: string, root: string, text: string) {
      if (!fallback && typeof Worker !== "undefined") {
        try {
          if (!worker) {
            worker = new Worker(new URL("./renameLinks.worker.ts", import.meta.url), {
              type: "module",
            });
            worker.postMessage(target);
          }
          const parser = worker;
          const edits = await new Promise<LinkEdit[] | null>((resolve, reject) => {
            const stop = () => {
              parser.terminate();
              worker = undefined;
              done(null);
            };
            const timer = window.setTimeout(stop, 8000);
            function done(result: LinkEdit[] | null, error?: unknown) {
              window.clearTimeout(timer);
              signal.removeEventListener("abort", stop);
              if (error) reject(error);
              else resolve(result);
            }
            signal.addEventListener("abort", stop, { once: true });
            parser.onmessage = (event) => done(event.data);
            parser.onerror = (event) => done(null, event);
            try {
              parser.postMessage({ path, root, text });
            } catch (error) {
              done(null, error);
            }
          });
          return edits;
        } catch {
          worker?.terminate();
          worker = undefined;
        }
      }
      fallback ??= (await import("./renameLinks")).linkRewriter(target);
      return fallback(path, root, text);
    },
    dispose() {
      worker?.terminate();
    },
  };
}

export interface IncomingLink {
  hit?: WorkspaceSearchMatch;
  path: string;
  label: string;
  line: number;
  column: number;
  snippet: string;
  dirty: boolean;
}

export async function findBacklinks(
  adapter: DesktopAdapter,
  workspaces: readonly Workspace[],
  state: AppState,
  path: string,
  signal: AbortSignal,
  mentions = false,
  alias?: string,
) {
  const links: IncomingLink[] = [];
  let count = 0;
  const plan = await scanReferences(
    adapter,
    workspaces,
    state,
    path,
    undefined,
    false,
    signal,
    (path, label, text, edits, dirty) => {
      count += edits.length;
      let start = 0,
        line = 1;
      for (const edit of edits) {
        if (links.length >= 200) break;
        let newline = text.indexOf("\n", start);
        while (newline !== -1 && newline < edit.start) {
          start = newline + 1;
          line++;
          newline = text.indexOf("\n", start);
        }
        const end = newline === -1 ? text.length : newline;
        const left = Math.max(start, edit.start - 70);
        const right = Math.min(end, left + 160);
        const snippet = text.slice(left, right);
        links.push({
          hit: {
            path,
            rootPath: "",
            relativePath: label,
            line,
            column: edit.start - start + 1,
            snippet,
            snippetMatchStart: edit.start - left,
            snippetMatchEnd: Math.min(edit.end, right) - left,
            matchLength: edit.end - edit.start,
            contextOnly: true,
          },
          path,
          label,
          line,
          column: edit.start - start + 1,
          dirty,
          snippet:
            (left === start ? "" : "…") +
            text.slice(left, Math.min(end, left + 160)).trim() +
            (end > left + 160 ? "…" : ""),
        });
      }
    },
    mentions,
    alias,
  );
  return {
    links,
    count,
    skipped: plan.skipped,
    ...(plan.skipReasons && { skipReasons: plan.skipReasons }),
  };
}

export function planReferences(
  adapter: DesktopAdapter,
  workspaces: readonly Workspace[],
  state: AppState,
  from: string,
  to: string,
  directory: boolean,
  signal: AbortSignal,
) {
  return scanReferences(adapter, workspaces, state, from, to, directory, signal);
}

// Only the explicit move dialog requests this. Check paths, never image bytes.
async function inspectMoveAssets(
  adapter: DesktopAdapter,
  source: string,
  root: string,
  text: string,
  signal: AbortSignal,
  plan: ReferencePlan,
) {
  const parser = createParser(
    { from: source, directory: false, markdown: [], inspectOnly: true },
    signal,
  );
  try {
    const targets = await parser.parse(source, root, text);
    if (!targets) {
      plan.skipped++;
      return;
    }
    const unique = [
      ...new Set(
        targets
          .map((t) => t.after)
          .filter((path) =>
            /\.(?:png|jpe?g|gif|webp|svg|avif|bmp|heic|tiff?|pdf|zip|docx?|xlsx?|pptx?|mp4|mp3|mov|wav)$/iu.test(
              path,
            ),
          ),
      ),
    ];
    if (!unique.length || signal.aborted) return;
    const paths = unique.slice(0, 128);
    plan.uninspected = unique.length - paths.length;
    const local = paths.filter((path) =>
      path.startsWith(root.replaceAll("\\", "/").replace(/\/$/u, "") + "/"),
    );
    const inspected =
      local.length && adapter.inspectDocuments
        ? await adapter.inspectDocuments(local).catch(() => [])
        : [];
    const status = new Map(inspected.map((f) => [f.path, f.status]));
    plan.attachments = paths.map((path) => ({
      path,
      status: status.get(path) ?? "unchecked",
    }));
  } catch {
    plan.skipped++;
  } finally {
    parser.dispose();
  }
}

async function scanReferences(
  adapter: DesktopAdapter,
  workspaces: readonly Workspace[],
  state: AppState,
  from: string,
  to: string | undefined,
  directory: boolean,
  signal: AbortSignal,
  onMatch?: (
    path: string,
    label: string,
    text: string,
    edits: LinkEdit[],
    dirty: boolean,
  ) => void,
  mentions = false,
  alias?: string,
): Promise<ReferencePlan> {
  const sources = new Map<string, { root: string; label: string }>();
  for (const { selection, nodes } of workspaces) {
    function visit(items: readonly WorkspaceNode[]) {
      for (const node of items) {
        if (node.kind === "directory") visit(node.children ?? []);
        if (
          node.kind !== "markdown" ||
          (sources.get(node.path)?.root.length ?? 0) >= selection.path.length
        )
          continue;
        sources.set(node.path, {
          root: selection.path,
          label: (workspaces.length > 1 ? selection.name + "/" : "") + node.relativePath,
        });
      }
    }
    visit(nodes);
  }
  const markdown = [...sources.keys()];
  const moving = !!to && !directory && siblingPath(from, "") !== siblingPath(to, "");
  const disk = markdown.filter(
    (p) => !state.sessions[p] && (!(onMatch || moving) || p !== from),
  );
  const filename = from.split(/[/\\]/u).at(-1)!;
  const custom = alias?.trim();
  if (mentions && custom && (custom.length > 80 || /[\r\n/\\\0]/u.test(custom)))
    throw Error("Invalid mention");
  const mention = mentions
    ? custom || filename.replace(/\.(md|markdown)$/iu, "")
    : undefined;
  if (mentions && !mention) return { files: [], skipped: 0 };
  const candidates = adapter.renameLinkCandidates
    ? await (mentions
        ? adapter.renameLinkCandidates(disk, custom ? custom + ".md" : filename, true)
        : adapter.renameLinkCandidates(disk, filename))
    : { paths: disk, skipped: 0 };
  const paths = new Set(candidates.paths);
  if (moving) paths.add(from);
  const plan: ReferencePlan = { files: [], skipped: candidates.skipped };
  // Reuse counters from the existing scan. Never reopen skipped documents.
  if (onMatch) {
    const reasons: ReferenceSkipReasons = { ...candidates.skipReasons };
    const missing = candidates.skipped - Object.values(reasons).reduce((n, v) => n + v, 0);
    if (missing > 0) reasons.unknown = missing;
    plan.skipReasons = reasons;
  }
  const skip = (why: keyof ReferenceSkipReasons) => {
    plan.skipped++;
    if (plan.skipReasons) plan.skipReasons[why] = (plan.skipReasons[why] ?? 0) + 1;
  };
  const parser = createParser({ from, to, directory, markdown, mention }, signal);
  try {
    for (const [path, { root, label }] of sources) {
      if (signal.aborted) break;
      if (onMatch && path === from) continue;
      const session = state.sessions[path];
      if (!session && !paths.has(path)) continue;
      let parsing = false;
      try {
        let original = session?.text,
          revision = session?.diskRevision;
        if (!session) {
          const result = await adapter.openDocument(path);
          if (
            result.status !== "editable" ||
            result.path !== path ||
            result.documentKind !== "markdown"
          ) {
            skip(result.status === "blocked" ? "blocked" : "unsupported");
            continue;
          }
          original = result.content;
          revision = result.diskRevision;
        }
        if (
          original === undefined ||
          session?.externalChange ||
          original.length > 2 * 1024 * 1024
        ) {
          skip(
            session?.externalChange
              ? "conflict"
              : original === undefined
                ? "unreadable"
                : "oversized",
          );
          continue;
        }
        if (moving && path === from) plan.sourceRevision = revision;
        if (
          mention
            ? !original.toLowerCase().includes(mention.toLowerCase())
            : !original.includes("]") && !original.includes("<")
        )
          continue;
        parsing = true;
        const edits = await parser.parse(path, root, original);
        if (!edits) {
          skip("parse");
          continue;
        }
        if (moving && path === from && !signal.aborted)
          await inspectMoveAssets(adapter, path, root, original, signal, plan);
        if (!edits.length) continue;
        if (onMatch) onMatch(path, label, original, edits, !!session?.dirty);
        else
          plan.files.push({
            path,
            label,
            edits,
            revision,
            editorKey: session?.editorKey,
            dirty: !!session?.dirty,
            // Closed files are re-read and revision-checked after confirmation.
            original: session || !revision ? original : undefined,
          });
      } catch {
        skip(parsing ? "parse" : "unreadable");
      }
    }
  } finally {
    parser.dispose();
  }
  return plan;
}

export async function updateReferences(
  adapter: DesktopAdapter,
  files: readonly ReferenceFile[],
  from: string,
  result: RenamedEntry,
  current: () => AppState,
  commit: (action: AppStateAction) => void,
) {
  const failures: string[] = [];
  for (const file of files) {
    try {
      const path = pathAfterRename(file.path, from, result.path);
      const session = current().sessions[path];
      const expected =
        file.path === from ? (result.diskRevision ?? file.revision) : file.revision;
      // React may have replayed the rename reducer while the disk read was
      // pending. Object identity changes then, but the editing session hasn't.
      const unchanged = (live: typeof session) =>
        live
          ? live.editorKey === file.editorKey &&
            live.path === path &&
            !live.externalChange &&
            live.text === file.original &&
            live.dirty === file.dirty &&
            live.diskRevision === expected
          : file.editorKey === undefined;
      if (!unchanged(session)) {
        failures.push(file.label);
        continue;
      }
      if (file.dirty && session) {
        commit({
          type: "document/edit",
          documentId: path,
          text: applyLinkEdits(session.text, file.edits),
          linkEdits: file.edits,
        });
        continue;
      }
      const disk = await adapter.openDocument(path);
      if (
        disk.status !== "editable" ||
        disk.path !== path ||
        disk.diskRevision !== expected ||
        (file.original !== undefined && file.original !== disk.content) ||
        (adapter.renameLinkCandidates && !expected) ||
        !unchanged(current().sessions[path])
      ) {
        failures.push(file.label);
        continue;
      }
      const text = applyLinkEdits(disk.content, file.edits);
      const saved = await adapter.saveDocument(path, text, expected);
      if (session && current().sessions[path]?.editorKey === session.editorKey) {
        commit({
          type: "document/reload",
          documentId: path,
          document: {
            path,
            text,
            diskMtimeMs: Date.now(),
            diskRevision: saved.diskRevision,
            mode: session.mode,
          },
          expectedText: session.text,
          expectedRevision: expected,
          allowDirty: false,
          linkEdits: file.edits,
        });
      }
    } catch {
      failures.push(file.label);
    }
  }
  return failures;
}
