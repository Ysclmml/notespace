import { restoreDialogFocus } from "../../app/shell/dialogFocus";
import { Fragment, useId, useLayoutEffect, useRef, useState } from "react";

import { matchingParts, parentCaptions, pathTerms } from "./quickCandidates";
import { owningRoot } from "./workspaceLocation";
import { useI18n } from "../../app/i18n";
import { FileGlyph } from "./FileGlyph";
import { SearchIcon } from "../../app/shell/icons";
import type {
  WorkspaceNode,
  WorkspaceSelection,
} from "../../infrastructure/tauri/desktopAdapter";

export interface QuickOpenCandidate {
  readonly node: WorkspaceNode;
  readonly tabId?: string;
  readonly group?: number;
  readonly recent?: boolean;
  readonly dirty?: boolean;
  readonly workspace: WorkspaceSelection;
}

interface QuickOpenProps {
  readonly tabsOnly?: boolean;
  readonly files: readonly QuickOpenCandidate[];
  readonly multipleRoots: boolean;
  readonly workspaces?: readonly { selection: WorkspaceSelection }[];
  readonly scope?: string;
  readonly onLayouts?: () => void;
  readonly onExpand?: () => void;
  readonly query: string;
  readonly onQuery: (value: string) => void;
  readonly onOpen: (file: QuickOpenCandidate) => void | Promise<string | undefined>;
  readonly onDismiss: () => void;
}

function matchedName(name: string, term: string) {
  if (!term) return name;
  const lower = name.toLowerCase();
  let start = lower.indexOf(term.toLowerCase());
  let end = start + term.length;
  if (start < 0) {
    const folded = term.toLowerCase().replace(/[\s_-]+/gu, "");
    const offsets: number[] = [];
    for (let i = 0; i < lower.length; i++) {
      if (!/[\s_-]/u.test(lower[i]!)) offsets.push(i);
    }
    const index = lower.replace(/[\s_-]+/gu, "").indexOf(folded);
    if (!folded || index < 0) return name;
    start = offsets[index]!;
    end = offsets[index + folded.length - 1]! + 1;
  }
  return (
    <>
      {name.slice(0, start)}
      <mark>{name.slice(start, end)}</mark>
      {name.slice(end)}
    </>
  );
}

function folderCaption(
  path: string,
  suffix: string | undefined,
  terms: string[],
  root: WorkspaceSelection,
  owner: string | undefined,
  showRoot: boolean,
) {
  const parts = path.replaceAll("\\", "/").split("/");
  const fileIndex = parts.length - 1;
  const rootIndex = root.path
    ? root.path.replaceAll("\\", "/").replace(/\/$/u, "").split("/").length - 1
    : -1;
  if (rootIndex >= 0) parts[rootIndex] = root.name;
  const hits = matchingParts(parts, terms) ?? new Map<number, string>();
  const folders = [...hits.keys()].filter((i) => i < fileIndex);
  const aboveRoot = folders.some((i) => i < rootIndex);
  const parent = parts.slice(rootIndex + 1, fileIndex).join("/");
  const shorten = !root.path || parent.length > 16;
  const keep =
    shorten && suffix && parent.endsWith("/" + suffix)
      ? fileIndex - suffix.split("/").length
      : rootIndex + 1;
  const segments: { prefix: string; label: string; term?: string }[] = [];
  if (root.path && !aboveRoot && (showRoot || !parent || hits.has(rootIndex))) {
    if (owner) segments.push({ prefix: "", label: owner.replace(/\/$/u, "") });
    segments.push({
      prefix: owner ? "/" : "",
      label: root.name,
      term: hits.get(rootIndex),
    });
  }
  const rootSize = segments.length;
  let gap = false;
  for (let i = aboveRoot ? 0 : rootIndex + 1; i < fileIndex; i++) {
    if (!parts[i]) continue;
    if (i < keep && !hits.has(i) && i !== rootIndex) {
      gap = true;
      continue;
    }
    let prefix = segments.length ? (segments.length === rootSize ? " / " : "/") : "";
    if (gap && (segments.length > rootSize || (root.path && !folders.length)))
      prefix += "…/";
    segments.push({ prefix, label: parts[i]!, term: hits.get(i) });
    gap = false;
  }
  return {
    text: segments.map(({ prefix, label }) => prefix + label).join(""),
    shown: segments.map(({ prefix, label, term }, i) => (
      <Fragment key={i}>
        {prefix}
        {matchedName(label, term ?? "")}
      </Fragment>
    )),
    nameTerm: hits.get(fileIndex) ?? "",
  };
}

export function QuickOpen({
  tabsOnly,
  files,
  multipleRoots,
  workspaces,
  scope,
  onExpand,
  onLayouts,
  query,
  onQuery,
  onOpen,
  onDismiss,
}: QuickOpenProps) {
  const { locale, t } = useI18n();
  const zh = locale === "zh-CN";
  const title = tabsOnly ? (zh ? "已打开的标签页" : "Open tabs") : t("quickOpen.title");
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const pointerIndex = useRef<number | null>(null);
  const [index, setIndex] = useState(0);
  const [failure, setFailure] = useState<string>();
  const attempt = useRef(0);
  const select = (next: number) => {
    if (next === selected) return;
    attempt.current++;
    setFailure(undefined);
    setIndex(next);
  };
  const open = async (file: QuickOpenCandidate) => {
    const id = ++attempt.current;
    setFailure(undefined);
    const message = await onOpen(file);
    if (id === attempt.current && message) {
      pointerIndex.current = null;
      setFailure(file.node.name + " · " + message);
    }
  };
  const multipleGroups = files.some((item) => item.group !== undefined && item.group !== 1);
  const selected = Math.min(index, files.length - 1);
  const captions = parentCaptions(files.map((item) => item.node));
  const terms = pathTerms(query);
  // Open tabs and recent files carry absolute paths. Resolve their label
  // without changing how the original candidate is opened.
  const labels = files.map(({ node, workspace }) => {
    if (workspace.path || !workspaces || node.path.startsWith("untitled:"))
      return workspace;
    const root = owningRoot(node.path, workspaces);
    return workspaces.find((item) => item.selection.path === root)?.selection ?? workspace;
  });
  const roots = multipleRoots
    ? parentCaptions(
        workspaces?.map((item) => item.selection) ?? labels.filter((item) => item.path),
        { duplicatesOnly: true },
      )
    : undefined;

  useLayoutEffect(() => {
    const previous = document.activeElement;
    if (previous instanceof HTMLElement && previous !== inputRef.current)
      returnFocus.current = previous;
    inputRef.current?.focus({ preventScroll: true });
    inputRef.current?.select();
  }, []);

  const dismiss = () => {
    onDismiss();
    restoreDialogFocus(returnFocus.current);
  };

  useLayoutEffect(() => {
    // A partially visible row under the mouse must not pull the list along.
    if (pointerIndex.current === selected) return;
    const list = listRef.current;
    const item = list?.children[selected];
    if (!list || !item) return;
    const bounds = list.getBoundingClientRect();
    const row = item.getBoundingClientRect();
    if (row.top < bounds.top) list.scrollTop += row.top - bounds.top;
    else if (row.bottom > bounds.bottom) list.scrollTop += row.bottom - bounds.bottom;
  }, [selected, query, failure]);

  return (
    <div
      className="quick-open-backdrop"
      onMouseDown={(event) => {
        event.preventDefault();
        dismiss();
      }}
    >
      <section
        aria-label={title}
        className="quick-open"
        role="dialog"
        aria-modal="true"
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return;
          if (event.key === "Tab") {
            event.preventDefault();
            const controls = Array.from(
              event.currentTarget.querySelectorAll<HTMLElement>(
                'input[role="combobox"], .quick-open__scope button',
              ),
            );
            const current = controls.indexOf(event.target as HTMLElement);
            controls[
              (current + (event.shiftKey ? -1 : 1) + controls.length) % controls.length
            ]?.focus({ preventScroll: true });
          } else if (event.key === "Escape" && event.target !== inputRef.current) {
            event.preventDefault();
            dismiss();
          }
        }}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <label>
          <SearchIcon />
          <input
            aria-activedescendant={selected < 0 ? undefined : `${listId}-${selected}`}
            aria-autocomplete="list"
            aria-controls={listId}
            aria-expanded="true"
            aria-label={title}
            ref={inputRef}
            onChange={(event) => {
              pointerIndex.current = null;
              setIndex(0);
              attempt.current++;
              setFailure(undefined);
              onQuery(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || event.keyCode === 229) return;
              if (event.key === "Escape") {
                event.preventDefault();
                dismiss();
                return;
              }
              if (selected < 0) return;
              pointerIndex.current = null;
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                const step = event.key === "ArrowDown" ? 1 : -1;
                select((selected + step + files.length) % files.length);
              } else if (event.key === "PageDown" || event.key === "PageUp") {
                event.preventDefault();
                const list = listRef.current;
                const row = list?.children[selected];
                if (!list || !(row instanceof HTMLElement)) return;
                const page = Math.max(
                  1,
                  Math.floor(list.clientHeight / (row.offsetHeight || 1)) - 1,
                );
                const next = selected + (event.key === "PageDown" ? page : -page);
                select(Math.max(0, Math.min(files.length - 1, next)));
              } else if (event.key === "Enter" && !event.repeat) {
                event.preventDefault();
                void open(files[selected]!);
              }
            }}
            placeholder={t("quickOpen.placeholder")}
            role="combobox"
            value={query}
          />
          <kbd aria-hidden="true">Esc</kbd>
        </label>
        {onLayouts && !tabsOnly && !scope && (
          <div className="quick-open__scope">
            <span>{zh ? "文件与标签" : "Files and tabs"}</span>
            <button type="button" onClick={onLayouts}>
              {zh ? "常用分屏…" : "Saved layouts…"}
            </button>
          </div>
        )}
        {tabsOnly && (
          <div className="quick-open__scope">
            <span>
              {title} · {files.length}
            </span>
          </div>
        )}
        {scope && (
          <div className="quick-open__scope">
            <span>{t("refs.scope", { name: scope })}</span>
            {onLayouts && !tabsOnly && (
              <button type="button" onClick={onLayouts}>
                {zh ? "常用分屏…" : "Saved layouts…"}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                pointerIndex.current = null;
                select(0);
                onExpand?.();
                inputRef.current?.focus({ preventScroll: true });
              }}
            >
              {t("refs.all")}
            </button>
          </div>
        )}
        <div
          aria-label={title}
          className="quick-open__results"
          data-paths={terms.length > 1 || undefined}
          id={listId}
          ref={listRef}
          role="listbox"
        >
          {files.map(({ node, tabId, group, recent, dirty }, position) => {
            const workspace = labels[position]!;
            const {
              text: directory,
              shown,
              nameTerm,
            } = folderCaption(
              node.path,
              captions.get(node.path),
              terms,
              workspace,
              roots?.get(workspace.path),
              multipleRoots,
            );
            const groupLabel =
              multipleGroups && group ? (zh ? "分屏 " : "Group ") + group : "";
            const source = tabId
              ? [tabsOnly ? "" : zh ? "已开" : "Open", groupLabel]
                  .filter(Boolean)
                  .join(" · ")
              : recent
                ? zh
                  ? "最近"
                  : "Recent"
                : "";
            const detail = [source, directory].filter(Boolean).join(" · ");
            const fileLabel = (dirty ? "• " : "") + node.name;
            return (
              <button
                aria-selected={selected === position}
                aria-label={detail ? fileLabel + " " + detail : fileLabel}
                id={`${listId}-${position}`}
                key={tabId ?? node.path}
                onMouseMove={() => {
                  if (position !== selected) {
                    pointerIndex.current = position;
                    select(position);
                  }
                }}
                onClick={() => void open(files[position]!)}
                onMouseDown={(event) => event.preventDefault()}
                role="option"
                tabIndex={-1}
                aria-description={node.path}
                type="button"
              >
                <FileGlyph node={node} />
                <span>
                  {dirty ? "• " : ""}
                  {matchedName(node.name, nameTerm)}
                </span>
                <small>
                  {directory && detail.endsWith(directory) ? (
                    <>
                      {detail.slice(0, -directory.length)}
                      {shown}
                    </>
                  ) : (
                    detail
                  )}
                </small>
                {selected === position && (
                  <svg
                    className="quick-open__return"
                    aria-hidden="true"
                    width="16"
                    height="16"
                    viewBox="0 0 20 20"
                    fill="none"
                  >
                    <path
                      d="M16 4v6a2 2 0 0 1-2 2H4m4-4-4 4 4 4"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                )}
              </button>
            );
          })}
        </div>
        {failure && (
          <div className="quick-open__failure" role="alert">
            {failure}
          </div>
        )}
        {files.length === 0 && <p role="status">{t("quickOpen.noResults")}</p>}
      </section>
    </div>
  );
}
