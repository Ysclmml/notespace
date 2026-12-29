import { restoreDialogFocus } from "../../app/shell/dialogFocus";
import { SearchIcon, CloseIcon } from "../../app/shell/icons";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { DesktopAdapter } from "../../infrastructure/tauri/desktopAdapter";
import { encodePath } from "../workspace/linkPaths";
import { prepareMarkdownImageSource } from "../editor/imageSource";
import {
  canCollect,
  collectionPlan,
  inspectImages,
  type CollectionPlan,
  type NoteImage,
  type NoteText,
} from "./imageInventory";
import "./NoteImages.css";

export interface ImageInventoryRequest {
  note: NoteText;
  others: NoteText[];
  directory: string | null;
  update?: (plan: CollectionPlan, commit: boolean) => boolean;
  locate?: (position: number, imageSource?: string) => void;
}

const basename = (path: string) => path.split(/[/\\]/u).at(-1)!;

export function ImageSample({ path, zh }: { path: string; zh: boolean }) {
  const [src, setSrc] = useState("");
  const [size, setSize] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    // Skip transient selections during arrow-key navigation. Pass a URI,
    // not the already decoded filename (which may contain #, % or ?).
    const timer = window.setTimeout(
      () =>
        void prepareMarkdownImageSource("", encodePath(path, true)).then(
          (source) => {
            if (live) setSrc(source);
          },
          () => {
            if (live) setFailed(true);
          },
        ),
      80,
    );
    return () => {
      window.clearTimeout(timer);
      live = false;
    };
  }, [path]);
  return (
    <div className="note-images__sample">
      {failed
        ? zh
          ? "无法预览"
          : "Preview unavailable"
        : src && (
            <img
              src={src}
              alt={basename(path)}
              decoding="async"
              onError={() => setFailed(true)}
              onLoad={(event) => {
                const img = event.currentTarget;
                setSize(img.naturalWidth + " × " + img.naturalHeight);
              }}
            />
          )}
      {size && <output>{size}</output>}
    </div>
  );
}

export function NoteImages({
  request,
  adapter,
  zh,
  close,
  reveal,
  copy,
}: {
  request: ImageInventoryRequest;
  adapter: DesktopAdapter;
  zh: boolean;
  close: (count?: number) => void;
  reveal: (path: string) => void;
  copy: (path: string) => void;
}) {
  const { note, others, update } = request;
  const dialog = useRef<HTMLDialogElement>(null);
  const live = useRef(false);
  const [report, setReport] = useState<Awaited<ReturnType<typeof inspectImages>>>();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string>();
  const [checked, setChecked] = useState<string[]>([]);
  const [directory, setDirectory] = useState(request.directory);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{ plan: CollectionPlan; uris: string[] }>();
  const [missing, setMissing] = useState(false);
  const target = directory ?? note.path.replace(/[/\\][^/\\]+$/u, "");
  const title = zh ? "本篇图片" : "Note images";
  const writable = !!update && !!adapter.collectLocalImages;
  useLayoutEffect(() => {
    live.current = true;
    const previous = document.activeElement;
    const el = dialog.current!;
    if (el.showModal) el.showModal();
    else el.open = true;
    return () => {
      live.current = false;
      restoreDialogFocus(previous, { close: () => el.close?.() });
    };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void inspectImages(note, others, adapter, controller.signal).then(
      (result) => {
        if (!controller.signal.aborted) setReport(result);
      },
      (e) => {
        if (!controller.signal.aborted)
          setError(
            e?.message === "large"
              ? zh
                ? "本篇超过 2,097,152 个字符或 1,000 张图片，已停止扫描"
                : "Scan limit reached (2M characters or 1,000 images)"
              : zh
                ? "无法检查本篇图片"
                : "Could not inspect note images",
          );
      },
    );
    return () => controller.abort();
  }, [note, others, adapter, zh]);
  const rows = report?.images ?? [];
  const shown = rows.filter(
    (r) =>
      (!missing || r.status !== "present") &&
      r.path.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const row = shown.find((r) => r.path === selected) ?? shown[0];
  const batch = checked.map((p) => rows.find((r) => r.path === p)!);
  const direct = (r: NoteImage) => r.links.filter((l) => l.role === "image").length;
  const issues = rows.filter((r) => r.status !== "present").length;
  const available = shown.filter((r) => canCollect(r, target));
  const status = (r: NoteImage) =>
    r.status === "missing"
      ? zh
        ? "缺失"
        : "Missing"
      : r.status !== "present"
        ? zh
          ? "不可读"
          : "Unreadable"
        : !direct(r)
          ? zh
            ? "链接或定义"
            : "Link or definition"
          : !canCollect(r, target)
            ? zh
              ? "已在目标目录"
              : "In destination"
            : zh
              ? direct(r) + " 处插图"
              : direct(r) + " embeds";
  const chooseDirectory = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const dir = await adapter.pickImageDirectory?.(zh ? "zh-CN" : "en-US");
      if (dir && live.current) {
        setDirectory(dir);
        setChecked(batch.filter((r) => canCollect(r, dir)).map((r) => r.path));
      }
    } catch {
      setError(zh ? "无法选择目录" : "Could not select folder");
    } finally {
      setBusy(false);
    }
  };
  const run = async () => {
    if (!checked.length || busy || !update || !adapter.collectLocalImages) return;
    setBusy(true);
    setError("");
    const stale = zh
      ? "正文已变化或引用不明确，请重新打开或在源码模式下整理"
      : "Note changed or ambiguous references. Reopen or use source mode.";
    try {
      if (preview && !update(preview.plan, false)) {
        setError(stale);
        return;
      }
      const uris = await adapter.collectLocalImages(
        note.path,
        directory,
        checked,
        preview?.uris,
      );
      if (!live.current) return;
      if (!preview) {
        const plan = collectionPlan(note, batch, uris);
        if (!update(plan, false)) {
          setError(stale);
          return;
        }
        setPreview({ plan, uris });
      } else if (
        uris.length === preview.uris.length &&
        uris.every((uri, i) => uri === preview.uris[i]) &&
        update(preview.plan, true)
      ) {
        close(uris.length);
      } else {
        setPreview(undefined);
        setError(
          zh
            ? "已保留副本，正文已变化，未更新链接"
            : "Copies kept. Note changed, links untouched.",
        );
      }
    } catch {
      setPreview(undefined);
      setError(
        zh
          ? "请检查目录和文件后重新预览。链接未改动，已完成的副本会保留。"
          : "Check the folder and files, then preview again. Links untouched, completed copies kept.",
      );
    } finally {
      setBusy(false);
    }
  };
  const cancel = () => {
    if (!busy) {
      if (preview) setPreview(undefined);
      else close();
    }
  };
  return (
    <dialog
      ref={dialog}
      aria-modal="true"
      aria-label={title}
      className="dialog-surface note-images"
      onCancel={(event) => {
        event.preventDefault();
        cancel();
      }}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <header>
        <h2>{preview ? (zh ? "确认归集" : "Review copies") : title}</h2>
        <span>{basename(note.path)}</span>
        <button
          className="dialog-close"
          type="button"
          disabled={busy}
          onClick={() => close()}
          aria-label={zh ? "关闭本篇图片" : "Close note images"}
        >
          <CloseIcon />
        </button>
      </header>
      {preview ? (
        <div className="note-images__plan">
          {batch.map((item, i) => (
            <div key={item.path}>
              <span>{item.path}</span>
              <strong>→ {preview.uris[i]}</strong>
            </div>
          ))}
          <p>
            {zh
              ? "保留原图，只更新本篇 " +
                preview.plan.edits.length +
                " 处插图，可一次撤销。"
              : "Originals kept. Only " +
                preview.plan.edits.length +
                " embeds in this note will change, in one undo step."}
          </p>
        </div>
      ) : (
        <>
          <div className="note-images__filter">
            <div className="search-field">
              <SearchIcon width="16" height="16" />
              <input
                type="search"
                aria-label={zh ? "筛选图片" : "Filter images"}
                placeholder={zh ? "文件名或路径" : "Name or path"}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <button type="button" aria-pressed={!missing} onClick={() => setMissing(false)}>
              {zh ? "全部 " : "All "}
              {rows.length}
            </button>
            <button type="button" aria-pressed={missing} onClick={() => setMissing(true)}>
              {zh ? "异常 " : "Issues "}
              {issues}
            </button>
          </div>
          <div className="note-images__body">
            <div className="note-images__list">
              {!report
                ? !error && (zh ? "正在检查…" : "Inspecting…")
                : !shown.length
                  ? zh
                    ? "没有匹配的本地图片"
                    : "No matching local images"
                  : null}
              {shown.map((r) => (
                <div
                  key={r.path}
                  data-active={row === r}
                  data-issue={r.status !== "present"}
                >
                  {writable && (
                    <input
                      className="dialog-choice"
                      type="checkbox"
                      aria-label={(zh ? "归集 " : "Collect ") + r.path}
                      disabled={
                        busy ||
                        !canCollect(r, target) ||
                        (!checked.includes(r.path) && checked.length >= 32)
                      }
                      checked={checked.includes(r.path)}
                      onChange={(e) => {
                        setSelected(r.path);
                        setChecked(
                          e.target.checked
                            ? [...checked, r.path]
                            : checked.filter((p) => p !== r.path),
                        );
                      }}
                    />
                  )}
                  <button
                    type="button"
                    aria-pressed={row === r}
                    onKeyDown={(event) => {
                      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
                      event.preventDefault();
                      const next =
                        event.key === "ArrowUp"
                          ? event.currentTarget.parentElement?.previousElementSibling
                          : event.currentTarget.parentElement?.nextElementSibling;
                      const button = next?.querySelector("button");
                      if (!button) return;
                      button.focus({ preventScroll: true });
                      button.click();
                      const list = next!.parentElement!;
                      const top =
                        button.getBoundingClientRect().top -
                        list.getBoundingClientRect().top;
                      if (top < 0) list.scrollTop += top;
                      else if (top + button.offsetHeight > list.clientHeight)
                        list.scrollTop += top + button.offsetHeight - list.clientHeight;
                    }}
                    onClick={() => setSelected(r.path)}
                  >
                    <strong>{basename(r.path)}</strong>
                    <span>
                      {status(r)}
                      {r.shared.length > 0 && (zh ? " · 共享" : " · Shared")}
                    </span>
                  </button>
                </div>
              ))}
            </div>
            {row && (
              <aside>
                {row.status === "present" && (
                  <ImageSample key={row.path} path={row.path} zh={zh} />
                )}
                <strong>{row.path}</strong>
                <div>
                  {zh
                    ? "本篇引用 " + row.links.length + " 处"
                    : row.links.length + " destinations"}{" "}
                  · {status(row)}
                </div>
                <div className="note-images__tools">
                  {request.locate && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        const image = row.links.find((entry) => entry.role === "image");
                        request.locate?.((image ?? row.links[0]!).start, image?.before);
                      }}
                    >
                      {zh ? "定位引用" : "Go to reference"}
                    </button>
                  )}
                  <button type="button" onClick={() => copy(row.path)}>
                    {zh ? "复制路径" : "Copy path"}
                  </button>
                  {row.status === "present" && (
                    <button type="button" onClick={() => reveal(row.path)}>
                      {zh ? "在文件夹中显示" : "Show in folder"}
                    </button>
                  )}
                </div>
                <div>
                  {zh ? "其他已打开笔记引用" : "Other open notes"} · {row.shared.length}
                  {!!report?.skipped &&
                    (zh
                      ? "（跳过 " + report.skipped + " 篇）"
                      : " (" + report.skipped + " skipped)")}
                </div>
                {row.shared.map((p) => (
                  <span key={p}>{p}</span>
                ))}
              </aside>
            )}
          </div>
        </>
      )}
      {error && (
        <div className="note-images__error" role="alert">
          {error}
        </div>
      )}
      <footer>
        {writable && !preview && (
          <button
            type="button"
            disabled={busy || (!checked.length && !available.length)}
            onClick={() => {
              const all = available.slice(0, 32);
              setChecked(checked.length ? [] : all.map((r) => r.path));
            }}
          >
            {checked.length
              ? zh
                ? "清空选择"
                : "Clear"
              : zh
                ? available.length > 32
                  ? "选择前 32 张"
                  : "全选可归集图片"
                : "Select up to 32"}
          </button>
        )}
        {writable && (
          <button
            type="button"
            className="note-images__dir"
            disabled={busy || !!preview || !adapter.pickImageDirectory}
            data-hint={target}
            onClick={() => void chooseDirectory()}
          >
            {preview
              ? zh
                ? "保存到 · "
                : "To · "
              : zh
                ? "选择目录 · "
                : "Choose folder · "}
            {target}
          </button>
        )}
        {(!writable || preview) && (
          <button type="button" disabled={busy} onClick={cancel}>
            {preview ? (zh ? "返回" : "Back") : zh ? "完成" : "Done"}
          </button>
        )}
        {writable && (
          <button
            type="button"
            className="primary-button"
            disabled={!checked.length || busy}
            onClick={() => void run()}
          >
            {busy
              ? zh
                ? "处理中…"
                : "Working…"
              : preview
                ? zh
                  ? "复制并更新链接"
                  : "Copy and update links"
                : (zh ? "预览归集" : "Preview copies") +
                  (checked.length ? " · " + checked.length : "")}
          </button>
        )}
      </footer>
    </dialog>
  );
}
