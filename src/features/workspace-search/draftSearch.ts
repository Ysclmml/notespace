import { visibleInScope } from "../../app/state/workspaceFocus";
import type { AppState } from "../../app/state";
import type { WorkspaceSearchMatch, WorkspaceSearchResponse } from "./types";

export async function searchDrafts(
  state: AppState,
  query: string,
  sensitive: boolean,
): Promise<WorkspaceSearchResponse> {
  const matches: WorkspaceSearchMatch[] = [];
  const seen = new Set<number>();
  const needle = new RegExp(
    query.replace(/[.*+?^$(){}|[\]\\]/gu, "\\$&"),
    sensitive ? "u" : "iu",
  );
  let truncated = false,
    budget = 0;
  scan: for (const id of state.tabOrder) {
    if (!visibleInScope(state, state.tabs[id]!)) continue;
    const session = state.sessions[state.tabs[id]!.current.documentId];
    if (!session?.dirty || seen.has(session.editorKey)) continue;
    seen.add(session.editorKey);
    const { text, path, editorKey } = session;
    let start = 0,
      line = 1;
    while (start < text.length) {
      const pos = text.indexOf("\n", start);
      const end = pos < 0 ? text.length : pos;
      const hit = needle.exec(text.slice(start, end));
      if (hit) {
        if (matches.length >= 200) {
          truncated = true;
          break scan;
        }
        const left = Math.max(start, start + hit.index - 64);
        const offset = start + hit.index - left;
        const snippet = text.slice(left, Math.min(end, left + 200));
        matches.push({
          path,
          draftKey: editorKey,
          rootPath: "",
          relativePath: path,
          line,
          column: hit.index + 1,
          snippet,
          matchLength: hit[0].length,
          snippetMatchStart: offset,
          snippetMatchEnd: Math.min(snippet.length, offset + hit[0].length),
        });
      }
      budget += end - start + 8;
      if (budget > 160000) {
        await new Promise((r) => setTimeout(r, 0));
        budget = 0;
      }
      start = end + 1;
      line++;
    }
  }
  return {
    matches,
    searchedFiles: seen.size,
    skippedFiles: 0,
    unavailableRoots: [],
    truncated,
  };
}
