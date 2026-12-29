import { expect, it, vi } from "vitest";
import type { AppState } from "../../app/state";
import type { DesktopAdapter } from "../../infrastructure/tauri/desktopAdapter";
import { findBacklinks, planReferences, updateReferences } from "./renameReferences";
import { resolveSearchHit } from "../workspace-search/resolveSearchHit";

it("relocates a shifted backlink and rejects a stale path in unrelated code", async () => {
  const result = await findBacklinks(
    {} as DesktopAdapter,
    [workspace],
    state,
    from,
    new AbortController().signal,
  );
  const hit = result.links[0]!.hit!;
  const shifted = "开头\n草稿 [来源](a.md)";
  expect(resolveSearchHit(shifted, hit)).toEqual({
    line: 2,
    position: shifted.indexOf("a.md"),
  });
  expect(resolveSearchHit("代码 a.md", hit)).toBeNull();
});

const from = "/notes/a.md",
  to = "/notes/sub/a.md",
  incoming = "/notes/b.md";

it.each(["replay", "reopen", "conflict", "edit", "version", "close"])(
  "rechecks a moved document after a deferred disk read: %s",
  async (mode) => {
    const original = "![图](a.png)";
    const session = {
      path: to,
      text: original,
      dirty: false,
      diskRevision: "new",
      editorKey: 4,
    };
    let current: typeof session | undefined = session;
    const saveDocument = vi.fn(async () => ({ diskRevision: "next" }));
    const adapter = {
      saveDocument,
      openDocument: async () => {
        current =
          mode === "close"
            ? undefined
            : {
                ...session,
                ...(mode === "reopen"
                  ? { editorKey: 5 }
                  : mode === "conflict"
                    ? { externalChange: {} }
                    : mode === "edit"
                      ? { text: "new draft", dirty: true }
                      : mode === "version"
                        ? { diskRevision: "other" }
                        : {}),
              };
        return { status: "editable", path: to, content: original, diskRevision: "new" };
      },
    } as unknown as DesktopAdapter;
    const file = {
      path: from,
      label: "a.md",
      editorKey: 4,
      revision: "old",
      dirty: false,
      original,
      edits: [{ before: "a.png", after: "../a.png", start: 5, end: 10 }],
    };
    const commit = vi.fn();
    const errors = await updateReferences(
      adapter,
      [file],
      from,
      { path: to, diskRevision: "new" },
      () => ({ sessions: { [to]: current } }) as unknown as AppState,
      commit,
    );
    if (mode === "replay") {
      expect(errors).toEqual([]);
      expect(saveDocument).toHaveBeenCalledExactlyOnceWith(to, "![图](../a.png)", "new");
      expect(commit).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ type: "document/reload", documentId: to }),
      );
    } else {
      expect(errors).toEqual(["a.md"]);
      expect(saveDocument).not.toHaveBeenCalled();
      expect(commit).not.toHaveBeenCalled();
    }
  },
);
const workspace = {
  selection: { path: "/notes", name: "notes" },
  nodes: [from, incoming].map((path) => ({
    kind: "markdown" as const,
    path,
    name: path.slice(7),
    relativePath: path.slice(7),
  })),
};
const state = {
  sessions: {
    [incoming]: {
      path: incoming,
      editorKey: 1,
      dirty: true,
      diskRevision: "2",
      text: "草稿 [来源](a.md)",
    },
  },
} as unknown as AppState;

it("accounts for preflight and local skips without reopening excluded files", async () => {
  const adapter = {
    renameLinkCandidates: vi.fn(async () => ({
      paths: [],
      skipped: 4,
      skipReasons: { unreadable: 1, budget: 2, blocked: 1 },
    })),
    openDocument: vi.fn(),
  };
  const conflict = {
    sessions: {
      [incoming]: { ...state.sessions[incoming], externalChange: { status: "missing" } },
    },
  } as unknown as AppState;
  const report = await findBacklinks(
    adapter as unknown as DesktopAdapter,
    [workspace],
    conflict,
    from,
    new AbortController().signal,
  );
  expect(report.skipped).toBe(5);
  expect(report.skipReasons).toEqual({ unreadable: 1, budget: 2, blocked: 1, conflict: 1 });
  expect(adapter.openDocument).not.toHaveBeenCalled();
});
it("always scans outgoing links, retaining dirty references in memory on partial failure", async () => {
  const saveDocument = vi.fn();
  const adapter = {
    renameLinkCandidates: async () => ({ paths: [], skipped: 0 }),
    openDocument: async (path: string) => ({
      status: "editable",
      documentKind: "markdown",
      path,
      diskRevision: path === from ? "1" : "changed",
      content: "![图片](x.png)",
    }),
    saveDocument,
  } as unknown as DesktopAdapter;
  const plan = await planReferences(
    adapter,
    [workspace],
    state,
    from,
    to,
    false,
    new AbortController().signal,
  );
  expect(plan.sourceRevision).toBe("1");
  expect(plan.files).toHaveLength(2);
  expect(plan.files.find((file) => file.path === from)?.edits[0]?.after).toBe("../x.png");
  const commit = vi.fn();
  const failures = await updateReferences(
    adapter,
    plan.files,
    from,
    { path: to, diskRevision: "3" },
    () => state,
    commit,
  );
  expect(failures).toEqual(["a.md"]);
  expect(saveDocument).not.toHaveBeenCalled();
  expect(commit).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      type: "document/edit",
      documentId: incoming,
      text: "草稿 [来源](sub/a.md)",
    }),
  );
});

it("treats punctuation in filenames as literal text when finding mentions", async () => {
  const text = "例 A+B.1，忽略 AAB.1 与 A+B01";
  const report = await findBacklinks(
    {} as DesktopAdapter,
    [workspace],
    { sessions: { [incoming]: { text, dirty: true } } } as unknown as AppState,
    "/notes/A+B.1.md",
    new AbortController().signal,
    true,
  );
  expect(report.links).toHaveLength(1);
  expect(report.links[0]!.hit!.column).toBe(3);
});

it("separates plain filename mentions from explicit links, inline code and metadata", async () => {
  const doc = "/notes/说明.md";
  const text =
    "---\ntags: 说明\n---\n# 说明\n\n阅读说明。\n\n[说明](说明.md)\n\n`说明`\n\n~~~\n说明\n~~~\n\n**说明**";
  const report = await findBacklinks(
    {} as DesktopAdapter,
    [workspace],
    { sessions: { [incoming]: { text, dirty: true } } } as unknown as AppState,
    doc,
    new AbortController().signal,
    true,
  );
  expect(report.links.map((r) => r.line)).toEqual([6, 16]);
  expect(report.links[0]?.dirty).toBe(true);
});

it("preflights local attachments once, avoiding remote, code, and out-of-root probes", async () => {
  const inspectDocuments = vi.fn(async (paths: string[]) =>
    paths.map((path) => ({ path, status: "missing" })),
  );
  const adapter = {
    inspectDocuments,
    renameLinkCandidates: async () => ({ paths: [], skipped: 0 }),
    openDocument: async (path: string) => ({
      status: "editable",
      documentKind: "markdown",
      path,
      diskRevision: "v",
      content:
        "![图](pic.png) ![图](pic.png#section) ![外](../out.png) ![远](https://example.com/a.png) `![例](code.png)`\n\n[p]: local.pdf",
    }),
  } as unknown as DesktopAdapter;
  const plan = await planReferences(
    adapter,
    [workspace],
    state,
    from,
    to,
    false,
    new AbortController().signal,
  );
  expect(inspectDocuments).toHaveBeenCalledExactlyOnceWith([
    "/notes/pic.png",
    "/notes/local.pdf",
  ]);
  expect(plan.attachments?.map((a) => a.status)).toEqual([
    "missing",
    "unchecked",
    "missing",
  ]);
  expect(plan.sourceRevision).toBe("v");
});

it("looks up an explicitly entered dotted alias without including code, links or other drafts", async () => {
  const renameLinkCandidates = vi.fn(async () => ({ paths: [], skipped: 0 }));
  const adapter = { renameLinkCandidates } as unknown as DesktopAdapter;
  const state = {
    sessions: { [incoming]: { text: "A.1 和 `A.1` 和 [A.1](x.md)", dirty: true } },
  } as unknown as AppState;
  const result = await findBacklinks(
    adapter,
    [workspace],
    state,
    from,
    new AbortController().signal,
    true,
    " A.1 ",
  );
  expect(renameLinkCandidates).toHaveBeenCalledExactlyOnceWith([], "A.1.md", true);
  expect(result.count).toBe(1);
  expect(result.links[0]?.column).toBe(1);
});
